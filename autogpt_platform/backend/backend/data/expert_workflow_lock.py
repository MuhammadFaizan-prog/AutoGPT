"""Serialize explicit schedule restarts with removal of the same installation."""

import asyncio
import contextlib
from collections.abc import AsyncIterator
from uuid import uuid4

from backend.data.redis_client import get_redis_async
from backend.executor.cluster_lock import AsyncClusterLock
from backend.util.exceptions import ConflictError


@contextlib.asynccontextmanager
async def workflow_trigger_lock(workflow_id: str) -> AsyncIterator[AsyncClusterLock]:
    # Trigger cleanup can take longer than a Prisma transaction. Keep the
    # installation available for retry until cleanup finishes, as before.
    lock = AsyncClusterLock(
        redis=await get_redis_async(),
        key=f"expert:workflow-triggers:{workflow_id}",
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
