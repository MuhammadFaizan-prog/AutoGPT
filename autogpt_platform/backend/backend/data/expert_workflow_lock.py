"""Serialize explicit schedule restarts with pauses, removal and archive."""

import asyncio
import contextlib
from collections.abc import AsyncIterator
from uuid import uuid4

from backend.data.redis_client import get_redis_async
from backend.executor.cluster_lock import AsyncClusterLock
from backend.util.exceptions import ConflictError


@contextlib.asynccontextmanager
async def workflow_trigger_lock(
    user_id: str, expert_id: str, *, wait: bool = False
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
    # A manual or budget pause should wait out a concurrent resume instead
    # of racing the scheduler between its eligibility check and the write.
    attempts = 51 if wait else 1
    for attempt in range(attempts):
        owner = await lock.try_acquire()
        if owner == lock.owner_id:
            break
        if owner is None or attempt == attempts - 1:
            raise ConflictError("Could not lock this workflow. Please retry.")
        await asyncio.sleep(0.1)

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
