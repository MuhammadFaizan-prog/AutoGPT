"""Keep a turn's final write and its post-save signal together."""

import logging
from collections.abc import Awaitable, Callable
from typing import TypeVar

from backend.util.background import spawn_background_task

logger = logging.getLogger(__name__)

_T = TypeVar("_T")
TurnSaved = Callable[[], Awaitable[None]]


async def save_final_turn(
    write: Awaitable[_T],
    on_turn_saved: TurnSaved | None,
) -> _T:
    # Keep the database write in the caller's cancellation scope. In
    # particular a cancelled baseline save must not outlive a later turn.
    result = await write
    if on_turn_saved is None:
        return result

    async def notify() -> None:
        try:
            await on_turn_saved()
        except Exception:
            logger.warning("Failed to notify readers of a saved turn", exc_info=True)

    # Only the signal can outlive the caller, and only after the rows commit.
    # Never wait for the notification between the database and cache writes.
    spawn_background_task(notify(), name="notify-saved-turn")
    return result
