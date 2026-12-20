"""Keep a turn's final write and its post-save signal together."""

import asyncio
import logging
from collections.abc import Awaitable, Callable

from backend.util.background import spawn_background_task

logger = logging.getLogger(__name__)

TurnSaved = Callable[[], Awaitable[None]]


async def save_final_turn(
    write: Awaitable[object],
    on_turn_saved: TurnSaved | None,
) -> None:
    # Keep the database write in the caller's cancellation scope. In
    # particular a cancelled baseline save must not outlive a later turn.
    await write
    if on_turn_saved is None:
        return

    async def notify() -> None:
        try:
            await on_turn_saved()
        except Exception:
            logger.warning("Failed to notify readers of a saved turn", exc_info=True)

    # Only the signal can outlive the caller, and only after the rows commit.
    await asyncio.shield(spawn_background_task(notify(), name="notify-saved-turn"))
