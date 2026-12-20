"""A stopped turn can finish saving after its stream has already closed."""

import asyncio
from unittest.mock import AsyncMock

import pytest

from backend.copilot.turn_save import save_final_turn
from backend.util.exceptions import RedisError


@pytest.mark.asyncio
@pytest.mark.parametrize("failure", [RuntimeError, RedisError])
async def test_failed_final_write_never_announces_saved_rows(failure) -> None:
    saved = AsyncMock()
    write = AsyncMock(side_effect=failure("write failed"))
    with pytest.raises(failure, match="write failed"):
        await save_final_turn(write(), saved)
    saved.assert_not_awaited()


@pytest.mark.asyncio
async def test_notification_failure_does_not_turn_a_save_into_a_failure() -> None:
    saved = AsyncMock(side_effect=RuntimeError("notification failed"))
    write = AsyncMock()
    await save_final_turn(write(), saved)
    write.assert_awaited_once()
    saved.assert_awaited_once()


@pytest.mark.asyncio
async def test_cancelled_baseline_write_cannot_replace_a_newer_turn() -> None:
    started = asyncio.Event()
    release = asyncio.Event()
    cache = ["original"]
    saved = AsyncMock()

    async def write() -> None:
        started.set()
        await release.wait()
        cache.append("stopped")

    driver = asyncio.create_task(save_final_turn(write(), saved))
    await asyncio.wait_for(started.wait(), timeout=5)
    driver.cancel()
    with pytest.raises(asyncio.CancelledError):
        await driver
    cache.append("successor")
    release.set()
    await asyncio.sleep(0)
    assert cache == ["original", "successor"]
    saved.assert_not_awaited()


@pytest.mark.asyncio
async def test_refresh_can_finish_after_cancel_once_rows_are_saved() -> None:
    started = asyncio.Event()
    release = asyncio.Event()
    refreshed = asyncio.Event()
    order: list[str] = []

    async def write() -> None:
        order.append("saved")

    async def refresh() -> None:
        started.set()
        await release.wait()
        order.append("refresh")
        refreshed.set()

    driver = asyncio.create_task(save_final_turn(write(), refresh))
    try:
        await asyncio.wait_for(started.wait(), timeout=5)
        driver.cancel()
        with pytest.raises(asyncio.CancelledError):
            await driver
        assert order == ["saved"]
    finally:
        release.set()
    await asyncio.wait_for(refreshed.wait(), timeout=5)
    assert order == ["saved", "refresh"]
