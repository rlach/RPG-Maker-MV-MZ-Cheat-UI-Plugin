export function collectTextQuestionAnswers(list, index) {
    const input = list?.[index];
    if (input?.code !== 303 && input?.code !== 103) return [];

    const [inputId, digits] = input.parameters;
    const answers = new Set();

    function scanChecks(start, indent) {
        let next = start;
        while (next < list.length && list[next]?.indent === indent) {
            const condition = list[next];
            if ([108, 408, 230].includes(condition.code)) {
                next++;
                continue;
            }
            const [type, testedId, property, answer, operator] = condition.parameters || [];
            if (condition.code !== 111 || testedId !== inputId) break;

            if (input.code === 103) {
                if (
                    type !== 1 ||
                    property !== 0 ||
                    operator !== 0 ||
                    !Number.isSafeInteger(answer) ||
                    answer < 0 ||
                    answer >= 10 ** digits
                )
                    break;
                answers.add(answer);
            } else {
                if (type !== 4 || property !== 1 || typeof answer !== 'string') break;
                if (answer.trim()) answers.add(answer);
            }
            do {
                next++;
            } while (list[next]?.indent > indent);
            if (list[next]?.code === 411 && list[next].indent === indent) {
                next = scanChecks(next + 1, indent + 1);
                while (list[next]?.indent > indent) next++;
            }
            if (list[next]?.code !== 412 || list[next].indent !== indent) break;
            next++;
        }
        return next;
    }

    scanChecks(index + 1, input.indent);
    return [...answers];
}

function normalizeAnswer(text) {
    return text.trim().normalize().toLowerCase();
}

export function buildTextQuestionOptions(answers, translate) {
    const candidates = answers.map((source) => {
        const translation = translate(source);
        const label = typeof translation === 'string' ? translation.trim() : '';
        return { source, label: label || source };
    });

    return candidates.map(({ source, label }) => {
        const key = normalizeAnswer(label);
        const ambiguous = candidates.some(
            (other) =>
                other.source !== source &&
                (normalizeAnswer(other.label) === key || normalizeAnswer(other.source) === key)
        );
        return { source, label: ambiguous ? source : label };
    });
}

export function resolveTextQuestionAnswer(input, options) {
    if (options.some(({ source }) => source === input)) return input;
    const key = normalizeAnswer(input);
    return (
        options.find(({ source, label }) => source !== label && normalizeAnswer(label) === key)
            ?.source ?? input
    );
}
