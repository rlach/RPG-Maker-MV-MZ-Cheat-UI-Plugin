export function imagePolygon(value, width, height, normalized = false) {
    if (!Array.isArray(value) || value.length !== 4)
        throw new Error('Expected four polygon vertices');
    const points = value.map((point) => {
        if (
            !Array.isArray(point) ||
            point.length !== 2 ||
            !point.every(Number.isFinite) ||
            point[0] < 0 ||
            point[1] < 0 ||
            point[0] > (normalized ? 1000 : width) ||
            point[1] > (normalized ? 1000 : height)
        ) {
            throw new Error('Polygon vertex is outside the image');
        }
        return normalized ? [(point[0] * width) / 1000, (point[1] * height) / 1000] : point;
    });
    const area = points.reduce((sum, [x, y], i) => {
        const [nextX, nextY] = points[(i + 1) % points.length];
        return sum + x * nextY - y * nextX;
    }, 0);
    if (!area) throw new Error('Polygon must enclose an area');
    return points;
}

export function resizeImageRectangle(rectangle, vertex, [x, y], width, height) {
    const opposite = (vertex + 2) % 4;
    const [ox, oy] = rectangle[opposite];
    const neighbors = [(opposite + 1) % 4, (opposite + 3) % 4];
    const axes = neighbors.map((index) => {
        const [nx, ny] = rectangle[index];
        const length = Math.hypot(nx - ox, ny - oy);
        const ux = (nx - ox) / length;
        const uy = (ny - oy) / length;
        const resizedLength = Math.max(Math.min(length, 1), (x - ox) * ux + (y - oy) * uy);
        return [ux * resizedLength, uy * resizedLength];
    });
    const resized = rectangle.map((_, index) => {
        if (index === opposite) return [ox, oy];
        if (index === vertex) return [ox + axes[0][0] + axes[1][0], oy + axes[0][1] + axes[1][1]];
        const [dx, dy] = axes[neighbors.indexOf(index)];
        return [ox + dx, oy + dy];
    });
    let factor = 1;
    resized.forEach(([px, py], index) => {
        const [startX, startY] = rectangle[index];
        if (px < 0 || px > width)
            factor = Math.min(factor, ((px < 0 ? 0 : width) - startX) / (px - startX));
        if (py < 0 || py > height)
            factor = Math.min(factor, ((py < 0 ? 0 : height) - startY) / (py - startY));
    });
    return rectangle.map(([px, py], index) => [
        Math.min(width, Math.max(0, px + (resized[index][0] - px) * factor)),
        Math.min(height, Math.max(0, py + (resized[index][1] - py) * factor)),
    ]);
}

function tracePolygon(context, polygon) {
    context.beginPath();
    polygon.forEach(([x, y], i) => (i ? context.lineTo(x, y) : context.moveTo(x, y)));
    context.closePath();
}

export function pickImageRegion(context, boxes, selected, x, y) {
    const containsPoint = ({ polygon }) => {
        tracePolygon(context, polygon);
        return context.isPointInPath(x, y);
    };
    if (selected && containsPoint(selected)) return selected;
    return [...boxes].reverse().find(containsPoint);
}

export function paintImageRegionOutlines(context, boxes, selectedId) {
    for (const { id, polygon } of boxes) {
        tracePolygon(context, polygon);
        context.strokeStyle = 'hsl(' + ((155 + id * 137.508) % 360) + ', 88%, 74%)';
        context.lineWidth = id === selectedId ? 5 : 2;
        context.stroke();
    }
}

export function paintNumberedImageRegions(
    context,
    boxes,
    { selectedId, translucent = false, warningThreshold = null } = {}
) {
    for (const { id, polygon } of boxes) {
        tracePolygon(context, polygon);
        const hue = (155 + id * 137.508) % 360;
        context.fillStyle = translucent
            ? 'hsla(' + hue + ', 70%, 48%, 0.18)'
            : 'hsl(' + hue + ', 38%, 18%)';
        context.fill();
    }
    paintImageRegionOutlines(context, boxes, selectedId);
    for (const { id, polygon, lock, isLocked, confidence, origin } of boxes) {
        const x = polygon.reduce((sum, point) => sum + point[0], 0) / polygon.length;
        const y = polygon.reduce((sum, point) => sum + point[1], 0) / polygon.length;
        context.font = 'bold 16px sans-serif';
        context.textAlign = 'center';
        context.textBaseline = 'middle';
        context.fillStyle = '#101419';
        const warning =
            Number.isFinite(confidence) &&
            warningThreshold !== null &&
            confidence < warningThreshold;
        const badges = translucent
            ? ((lock ? lock !== 'none' : isLocked) ? ' 🔒' : '') +
              (origin === 'llm' ? ' 🤖' : '') +
              (warning ? ' ⚠️' : '')
            : '';
        const label = String(id) + badges;
        const width = context.measureText(label).width + 6;
        context.fillRect(x - width / 2, y - 10, width, 20);
        context.fillStyle = 'hsl(' + ((155 + id * 137.508) % 360) + ', 88%, 74%)';
        context.fillText(label, x, y);
    }
}

export function hasDistinctImageTranslation({ detectedText, translation, isUnreadable }) {
    return Boolean(
        !isUnreadable &&
        translation?.trim() &&
        translation.trim().toLowerCase() !== detectedText?.trim().toLowerCase()
    );
}

export const DEFAULT_IMAGE_REPLACEMENT_STYLE = 'outline';
export const DEFAULT_IMAGE_OUTLINE_WIDTH = 12;

export function normalizeImageOutlineWidth(value) {
    const width = Number(value);
    return value == null || value === '' || !Number.isFinite(width)
        ? DEFAULT_IMAGE_OUTLINE_WIDTH
        : Math.min(12, Math.max(0.5, width));
}

export function spineSectionRotation(box, spineSections) {
    const parse = (id) => {
        if (typeof id !== 'string') return null;
        const parts = id.split(',').map(Number);
        if (parts.length !== 5 || !parts.every(Number.isSafeInteger)) return null;
        const [x, y, width, height, rotation] = parts;
        if (x < 0 || y < 0 || width < 1 || height < 1 || ![0, 90, 180, 270].includes(rotation))
            return null;
        return { x, y, width, height, rotation };
    };
    const direct = parse(box?.spineSection);
    if (direct) return direct.rotation;
    if (spineSections && typeof spineSections === 'object' && box?.polygon?.length === 4) {
        const xs = box.polygon.map(([px]) => px);
        const ys = box.polygon.map(([, py]) => py);
        const left = Math.min(...xs);
        const right = Math.max(...xs);
        const top = Math.min(...ys);
        const bottom = Math.max(...ys);
        let bestOverlap = 0;
        let bestSectionArea = 0;
        let bestRotation = 0;
        for (const key of Object.keys(spineSections)) {
            const section = parse(key);
            if (!section) continue;
            const { x, y, width, height, rotation } = section;
            const turned = rotation % 180 !== 0;
            const ow = Math.min(right, x + (turned ? height : width)) - Math.max(left, x);
            const oh = Math.min(bottom, y + (turned ? width : height)) - Math.max(top, y);
            if (ow <= 0 || oh <= 0) continue;
            const overlapArea = ow * oh;
            const sectionArea = width * height;
            if (
                overlapArea > bestOverlap ||
                (overlapArea === bestOverlap && sectionArea > bestSectionArea)
            ) {
                bestOverlap = overlapArea;
                bestSectionArea = sectionArea;
                bestRotation = rotation;
            }
        }
        return bestRotation;
    }
    return 0;
}

function imageTextFrame(polygon, spineRotation = 0) {
    const [p0, p1, p2, p3] = polygon;
    const axis = (start, end, reverseStart, reverseEnd) => [
        end[0] - start[0] + reverseEnd[0] - reverseStart[0],
        end[1] - start[1] + reverseEnd[1] - reverseStart[1],
    ];
    const first = axis(p0, p1, p3, p2);
    const second = axis(p1, p2, p0, p3);
    const rotRad = [90, 180, 270].includes(spineRotation) ? (spineRotation * Math.PI) / 180 : 0;
    const cosR = Math.round(Math.cos(rotRad));
    const sinR = Math.round(Math.sin(rotRad));
    const rotateAxis = ([x, y]) => [x * cosR - y * sinR, x * sinR + y * cosR];
    const uprightFirst = rotRad ? rotateAxis(first) : first;
    const uprightSecond = rotRad ? rotateAxis(second) : second;
    const length = ([x, y]) => Math.hypot(x, y);
    const [ux, uy] =
        length(uprightSecond) > length(uprightFirst) * 1.1
            ? uprightSecond
            : length(uprightFirst) > length(uprightSecond) * 1.1
              ? uprightFirst
              : Math.abs(uprightFirst[0]) >= Math.abs(uprightSecond[0])
                ? uprightFirst
                : uprightSecond;
    const uprightAngle = Math.atan2(
        ux < -1e-8 ? -uy : Math.abs(ux) < 1e-8 ? Math.abs(uy) : uy,
        Math.abs(ux)
    );
    const angle = uprightAngle - rotRad;
    const [cx, cy] = polygon.reduce(([x, y], [px, py]) => [x + px / 4, y + py / 4], [0, 0]);
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const points = polygon.map(([x, y]) => [
        (x - cx) * cos + (y - cy) * sin,
        (y - cy) * cos - (x - cx) * sin,
    ]);
    const width = Math.max(...points.map(([x]) => Math.abs(x)));
    const height = Math.max(...points.map(([, y]) => Math.abs(y)));
    let factor = 1;
    for (const [index, [x, y]] of points.entries()) {
        const [nx, ny] = points[(index + 1) % points.length];
        const a = ny - y;
        const b = x - nx;
        const extent = Math.abs(a) * width + Math.abs(b) * height;
        if (extent) factor = Math.min(factor, Math.abs(a * x + b * y) / extent);
    }
    return { cx, cy, angle, width: width * factor * 2, height: height * factor * 2 };
}

function fitImageText(context, translation, width, height) {
    const paragraphs = translation
        .split(/\r\n|\r|\n/)
        .map(
            (line) =>
                line
                    .trim()
                    .match(
                        /(?:[\u3040-\u30ff\u3400-\u9fff]|[^\s\u3040-\u30ff\u3400-\u9fff]+)\s*/gu
                    ) || []
        );
    // Measure against a stable reference size so the search can reuse line widths.
    const referenceSize = 100;
    const spacing = 1.13;
    context.font = 'bold ' + referenceSize + 'px sans-serif';
    const widths = new Map();
    const measure = (line) => {
        if (!widths.has(line)) widths.set(line, context.measureText(line).width / referenceSize);
        return widths.get(line);
    };
    const layout = (size) => {
        const maxWidth = width / size;
        const lines = [];
        for (const paragraph of paragraphs) {
            let line = '';
            for (const token of paragraph) {
                if (measure(token.trimEnd()) > maxWidth) return null;
                if (line && measure((line + token).trimEnd()) > maxWidth) {
                    lines.push(line.trimEnd());
                    line = '';
                }
                line += token;
            }
            lines.push(line.trimEnd());
        }
        return size * (1 + (lines.length - 1) * spacing) <= height ? lines : null;
    };
    let size = 0;
    let limit = height;
    let lines = [];
    for (let attempt = 0; attempt < 14; attempt++) {
        const next = (size + limit) / 2;
        const result = layout(next);
        if (result) {
            size = next;
            lines = result;
        } else limit = next;
    }
    return { lines, size, step: size * spacing };
}

export function paintTranslatedImageRegions(
    context,
    boxes,
    mode = DEFAULT_IMAGE_REPLACEMENT_STYLE,
    outlineWidth
) {
    for (const box of boxes) {
        if (!hasDistinctImageTranslation(box)) continue;
        const { polygon, translation } = box;
        const xs = polygon.map(([x]) => x);
        const ys = polygon.map(([, y]) => y);
        const left = Math.min(...xs);
        const top = Math.min(...ys);
        const width = Math.max(...xs) - left;
        const height = Math.max(...ys) - top;
        context.save();
        tracePolygon(context, polygon);
        context.clip();
        if (mode === 'erase') context.clearRect(left, top, width, height);
        else if (mode !== 'outline') {
            context.fillStyle = 'rgba(0, 0, 0, 0.72)';
            context.fillRect(left, top, width, height);
        }
        const frame = imageTextFrame(polygon, box.spineRotation ?? spineSectionRotation(box));
        if (!frame.width || !frame.height) {
            context.restore();
            continue;
        }
        const { lines, size, step } = fitImageText(
            context,
            translation,
            frame.width * 0.94,
            frame.height * 0.88
        );
        context.translate(frame.cx, frame.cy);
        context.rotate(frame.angle);
        context.font = 'bold ' + size + 'px sans-serif';
        context.textAlign = 'center';
        context.textBaseline = 'middle';
        context.lineWidth = mode === 'outline' ? normalizeImageOutlineWidth(outlineWidth) : 2;
        context.strokeStyle = mode === 'outline' ? 'rgba(0, 0, 0, 0.55)' : '#111';
        context.lineJoin = 'round';
        context.fillStyle = '#fff';
        const firstLineY = (-(lines.length - 1) * step) / 2;
        for (const [index, line] of lines.entries()) {
            if (!line) continue;
            const y = firstLineY + index * step;
            context.strokeText(line, 0, y);
            context.fillText(line, 0, y);
        }
        context.restore();
    }
}
