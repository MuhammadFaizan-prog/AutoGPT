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
    *,
    shield: bool = False,
) -> None:
    async def write_and_notify() -> None:
        await write
        if on_turn_saved is not None:
            try:
                await on_turn_saved()
            except Exception:
                # A failed notification must not invalidate the saved checkpoint.
                logger.warning(
                    "Failed to notify readers of a saved turn", exc_info=True
                )

    if shield:
        # The SDK write can outlive the cancelled stream driver. Keep the
        # callback in that same task so it still runs after a successful save.
        await asyncio.shield(
            spawn_background_task(write_and_notify(), name="save-final-turn")
        )
    else:
        await write_and_notify()
