/**
 * Human-readable duration for cooldown messages.
 *
 * Config values are milliseconds, so a hardcoded "30 minutes" drifts as soon as
 * `workCooldown` changes. Values below a minute stay in seconds, then minutes,
 * then hours; the largest two units are enough for Discord footers.
 */
function formatDuration(ms) {
    const totalSeconds = Math.max(0, Math.round(Number(ms) / 1000) || 0);
    if (totalSeconds < 60) {
        return `${totalSeconds} second${totalSeconds === 1 ? '' : 's'}`;
    }
    const totalMinutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    if (totalMinutes < 60) {
        if (!seconds) return `${totalMinutes} minute${totalMinutes === 1 ? '' : 's'}`;
        return `${totalMinutes}m ${seconds}s`;
    }
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    if (!minutes) return `${hours} hour${hours === 1 ? '' : 's'}`;
    return `${hours}h ${minutes}m`;
}

module.exports = { formatDuration };
