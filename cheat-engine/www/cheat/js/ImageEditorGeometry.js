const midpoint = ([x, y], [u, v]) => [(x + u) / 2, (y + v) / 2];
const center = (p) => midpoint(midpoint(p[0], p[2]), midpoint(p[1], p[3]));
export function rectangleBetween([x, y], [u, v]) {
    const l = Math.min(x, u),
        r = Math.max(x, u),
        t = Math.min(y, v),
        b = Math.max(y, v);
    return [
        [l, t],
        [r, t],
        [r, b],
        [l, b],
    ];
}
export function rotationStem(p, unit) {
    const [x, y] = midpoint(p[0], p[1]),
        [cx, cy] = center(p);
    const k = (24 * unit) / (Math.hypot(x - cx, y - cy) || 1);
    return [
        [x, y],
        [x + (x - cx) * k, y + (y - cy) * k],
    ];
}
export function editorHandle(p, [x, y], unit) {
    const near = ([a, b]) => Math.hypot(x - a, y - b) <= 6 * unit;
    if (near(rotationStem(p, unit)[1])) return { rotate: true, cursor: 'grab' };
    const [cx, cy] = center(p);
    const cursor = (a, b) =>
        ['ew', 'nwse', 'ns', 'nesw'][(Math.round((Math.atan2(b, a) * 4) / Math.PI) + 4) % 4] +
        '-resize';
    const vertex = p.findIndex(near);
    if (vertex >= 0) return { vertex, cursor: cursor(p[vertex][0] - cx, p[vertex][1] - cy) };
    for (let edge = 0; edge < 4; edge++) {
        const [a, b] = p[edge],
            [u, v] = p[(edge + 1) % 4],
            dx = u - a,
            dy = v - b;
        const t = ((x - a) * dx + (y - b) * dy) / (dx * dx + dy * dy);
        if (t >= 0 && t <= 1 && near([a + t * dx, b + t * dy]))
            return { edge, cursor: cursor(-dy, dx) };
    }
}
export function transformRegion({ original: p, edge, rotate, start }, [x, y], w, h) {
    if (rotate) {
        const [a, b] = center(p),
            angle = Math.atan2(y - b, x - a) - Math.atan2(start[1] - b, start[0] - a);
        const c = Math.cos(angle),
            s = Math.sin(angle);
        return p.map(([u, v]) => [a + (u - a) * c - (v - b) * s, b + (u - a) * s + (v - b) * c]);
    }
    let dx = x - start[0],
        dy = y - start[1];
    const moves = (i) => edge === undefined || i === edge || i === (edge + 1) % 4;
    if (edge !== undefined) {
        const [a, b] = p[edge],
            [u, v] = p[(edge + 1) % 4],
            nx = b - v,
            ny = u - a;
        const k = (dx * nx + dy * ny) / (nx * nx + ny * ny || 1);
        dx = k * nx;
        dy = k * ny;
    }
    let factor = 1;
    p.forEach(([a, b], i) => {
        if (!moves(i)) return;
        if (dx) factor = Math.min(factor, ((dx > 0 ? w : 0) - a) / dx);
        if (dy) factor = Math.min(factor, ((dy > 0 ? h : 0) - b) / dy);
    });
    return p.map(([a, b], i) => (moves(i) ? [a + factor * dx, b + factor * dy] : [a, b]));
}
