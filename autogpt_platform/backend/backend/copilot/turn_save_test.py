"""A stopped turn can finish saving after its stream has already closed."""

import asyncio
from unittest.mock import AsyncMock

import pytest

from backend.copilot.turn_save import save_final_turn


@pytest.mark.asyncio
@pytest.mark.parametrize("shield", [False, True], ids=["baseline", "sdk"])
async def test_failed_final_write_never_announces_saved_rows(shield: bool) -> None:
    saved = AsyncMock()
    write = AsyncMock(side_effect=RuntimeError("write failed"))
    with pytest.raises(RuntimeError, match="write failed"):
        await save_final_turn(write(), saved, shield=shield)
    saved.assert_not_awaited()


@pytest.mark.asyncio
async def test_notification_failure_does_not_turn_a_save_into_a_failure() -> None:
    saved = AsyncMock(side_effect=RuntimeError("notification failed"))
    write = AsyncMock()
    await save_final_turn(write(), saved)
    write.assert_awaited_once()
    saved.assert_awaited_once()


@pytest.mark.asyncio
async def test_shielded_save_refreshes_when_it_finishes_after_cancel() -> None:
    started = asyncio.Event()
    release = asyncio.Event()
    refreshed = asyncio.Event()
    order: list[str] = []

    async def write() -> None:
        started.set()
        await release.wait()
        order.append("saved")

    async def refresh() -> None:
        order.append("refresh")
        refreshed.set()

    driver = asyncio.create_task(save_final_turn(write(), refresh, shield=True))
    try:
        await asyncio.wait_for(started.wait(), timeout=5)
        driver.cancel()
        with pytest.raises(asyncio.CancelledError):
            await driver
        assert order == []
    finally:
        release.set()
    await asyncio.wait_for(refreshed.wait(), timeout=5)
    assert order == ["saved", "refresh"]
