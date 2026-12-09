export function recordImageReview(previous, detected, reviewed) {
    const samples = [...(previous?.confidenceStats?.samples || [])];
    const byId = new Map(reviewed.map((box) => [box.id, box]));
    let llmAdded = previous?.confidenceStats?.llmAdded || 0;
    for (const box of detected) {
        if (!Number.isFinite(box.confidence)) continue;
        const result = byId.get(box.id);
        const outcome = !result ? 'rejected' : result.isUnreadable ? 'unreadable' : 'accepted';
        const index = box.confidenceSample ?? samples.length;
        samples[index] = { score: box.confidence, outcome };
        if (result) byId.set(box.id, { ...result, confidenceSample: index });
    }
    const ids = new Set(detected.map(({ id }) => id));
    for (const box of reviewed) if (!ids.has(box.id)) llmAdded++;
    return {
        boxes: [...byId.values()],
        confidenceStats: {
            samples,
            llmAdded,
            removedByOrigin: previous?.confidenceStats?.removedByOrigin || {},
        },
    };
}

export function recordImageRegionRemovals(record, nextBoxes) {
    const ids = new Set(nextBoxes.map(({ id }) => id));
    const stats = record.confidenceStats || {};
    const removedByOrigin = { ...stats.removedByOrigin };
    const samples = [...(stats.samples || [])];
    for (const box of record.boxes) {
        if (ids.has(box.id)) continue;
        const origin = box.origin || 'unknown';
        removedByOrigin[origin] = (removedByOrigin[origin] || 0) + 1;
        const index = box.confidenceSample;
        if (samples[index]) samples[index] = { ...samples[index], manuallyRemoved: true };
    }
    return { ...stats, samples, removedByOrigin };
}

export function summarizeImageConfidence(records) {
    const bins = new Map();
    const removed = {};
    let llmAdded = 0;
    for (const { confidenceStats } of records) {
        if (!confidenceStats) continue;
        llmAdded += confidenceStats.llmAdded || 0;
        for (const [origin, count] of Object.entries(confidenceStats.removedByOrigin || {})) {
            removed[origin] = (removed[origin] || 0) + count;
        }
        for (const sample of confidenceStats.samples || []) {
            const score = Math.min(99, Math.floor(sample.score * 100 + 1e-10));
            const bucket = bins.get(score) || {
                score,
                accepted: 0,
                rejected: 0,
                unreadable: 0,
                removed: 0,
                removedAfterAcceptance: 0,
                total: 0,
            };
            bucket.total++;
            bucket[sample.manuallyRemoved ? 'removed' : sample.outcome]++;
            if (sample.manuallyRemoved && sample.outcome === 'accepted')
                bucket.removedAfterAcceptance++;
            bins.set(score, bucket);
        }
    }
    return { bins: [...bins.values()].sort((a, b) => a.score - b.score), llmAdded, removed };
}
