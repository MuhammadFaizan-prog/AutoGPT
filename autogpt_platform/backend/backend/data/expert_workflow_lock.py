"""Serialize explicit schedule restarts with workflow removal."""

import asyncio
import contextlib
from collections.abc import AsyncIterator, Iterator
from uuid import uuid4

from apscheduler.jobstores.sqlalchemy import SQLAlchemyJobStore
from sqlalchemy import column, select, table

from backend.data.redis_client import get_redis_async
from backend.executor.cluster_lock import AsyncClusterLock
from backend.util.exceptions import ConflictError


@contextlib.asynccontextmanager
async def workflow_trigger_lock(
    user_id: str, expert_id: str
) -> AsyncIterator[AsyncClusterLock]:
    # An expert can have two installations of one graph. Removal sweeps
    # both, so locking one installation ID would not cover every restart.
    # Trigger cleanup can take longer than a Prisma transaction. Keep the
    # installation available for retry until cleanup finishes, as before.
    lock = AsyncClusterLock(
        redis=await get_redis_async(),
        key=f"expert:workflow-triggers:{user_id}:{expert_id}",
        owner_id=uuid4().hex,
        timeout=300,
    )
    if await lock.try_acquire() != lock.owner_id:
        raise ConflictError("Could not lock this workflow. Please retry.")

    async def renew() -> None:
        while True:
            await asyncio.sleep(60)
            if not await lock.refresh():
                return

    heartbeat = asyncio.create_task(renew())
    try:
        yield lock
    finally:
        heartbeat.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await heartbeat
        await lock.release()


@contextlib.contextmanager
def active_installation(
    store: SQLAlchemyJobStore, user_id: str, expert_id: str, workflow_id: str
) -> Iterator[None]:
    """Keep the pause and installation checks valid through the local job write.

    The execution store is in the platform database. A pause or archive writes
    the expert row and removal locks the installation before unlinking it. None
    of those database stops should depend on Redis being available to pause.
    """
    schema = store.jobs_t.schema
    expert = table(
        "Expert",
        column("id"),
        column("ownerUserId"),
        column("isArchived"),
        column("isTemplate"),
        column("visibility"),
        column("schedulesPausedAt"),
        schema=schema,
    )
    workflow = table("ExpertWorkflow", column("id"), column("expertId"), schema=schema)
    statement = (
        select(workflow.c.id)
        .select_from(workflow.join(expert, workflow.c.expertId == expert.c.id))
        .where(
            workflow.c.id == workflow_id,
            expert.c.id == expert_id,
            expert.c.ownerUserId == user_id,
            expert.c.isArchived.is_(False),
            expert.c.isTemplate.is_(False),
            expert.c.visibility == "PRIVATE",
            expert.c.schedulesPausedAt.is_(None),
        )
        .with_for_update(read=True)
    )
    with store.engine.begin() as connection:
        if connection.execute(statement).first() is None:
            raise ConflictError("This workflow is no longer active on the expert.")
        yield
