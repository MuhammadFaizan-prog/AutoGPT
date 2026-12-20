"""Keep a turn's final write and its post-save signal together."""

import asyncio
import logging
from collections.abc import Awaitable, Callable

from backend.util.background import spawn_background_task
from backend.util.exceptions import SessionCacheWriteError

logger = logging.getLogger(__name__)

TurnSaved = Callable[[], Awaitable[None]]


async def save_final_turn(
    write: Awaitable[object],
    on_turn_saved: TurnSaved | None,
) -> None:
    async def notify() -> None:
        if on_turn_saved is not None:
            try:
                await on_turn_saved()
            except Exception:
                # A failed notification must not invalidate the saved checkpoint.
                logger.warning(
                    "Failed to notify readers of a saved turn", exc_info=True
                )

    async def write_and_notify() -> None:
        try:
            await write
        except SessionCacheWriteError:
            # Readers can already fetch the committed rows. The engine still
            # needs the original cache error for checkpoint recovery.
            await notify()
            raise
        await notify()

    # Both engines can outlive the processor's stop grace period. Keep the
    # refresh with the write even when the stream driver is cancelled again.
    await asyncio.shield(
        spawn_background_task(write_and_notify(), name="save-final-turn")
    )
