import { expect, it } from 'vitest';
import {
    recordImageRegionRemovals,
    recordImageReview,
    summarizeImageConfidence,
} from '../../../../../cheat-engine/www/cheat/js/ImageTranslationConfidence.js';

it('retains accepted, rejected and manually removed Paddle scores and counts LLM additions', () => {
    const a = { id: 1, confidence: 0.65, origin: 'paddle' };
    const b = { id: 2, confidence: 0.655, origin: 'paddle' };
    const c = { id: 3, confidence: 0.75, origin: 'paddle', isUnreadable: true };
    const added = { id: 4, origin: 'llm' };
    const review = recordImageReview(null, [a, b, c], [a, c, added]);
    const rereview = recordImageReview(review, review.boxes, review.boxes);
    const confidenceStats = recordImageRegionRemovals(rereview, [added]);
    expect(summarizeImageConfidence([{ confidenceStats }])).toEqual({
        bins: [
            { score: 65, total: 2, accepted: 0, rejected: 1, unreadable: 0, removed: 1, removedAfterAcceptance: 1 },
            { score: 75, total: 1, accepted: 0, rejected: 0, unreadable: 0, removed: 1, removedAfterAcceptance: 0 },
        ],
        llmAdded: 1,
        removed: { paddle: 2 },
    });
});
