import { BasePluginTranslator } from '../BasePluginTranslator.js';

const MOTION_EXTRA_PROMPT =
    'Preserve this presentation control and all its parameters exactly. Keep it in its original position; do not translate its parameters.';
const BRACKETED_MOTION_DESCRIPTION =
    'SRD_ShakingText: authored bracketed motion control; preserve arguments unchanged.';

function createMotionTag(tagSymbol, description, type = 'withoutParameter', bracket = 'none') {
    return {
        tagSymbol,
        description,
        style: 'escape',
        type,
        bracket,
        maskValue: true,
        requiredConsistency: true,
        reservedWidth: 0,
        extraPrompt: MOTION_EXTRA_PROMPT,
    };
}

function createMotionVariants(tagSymbol, description) {
    return [
        createMotionTag(tagSymbol, description, 'withoutParameter', 'none'),
        createMotionTag(tagSymbol, description, 'withCustomParameter', '<'),
        createMotionTag(tagSymbol, BRACKETED_MOTION_DESCRIPTION, 'withCustomParameter', '['),
    ];
}

export class SrdShakingTextTranslator extends BasePluginTranslator {
    getPluginName() {
        return 'SRD_ShakingText';
    }

    enablePluginTranslation() {
        this.registerPluginCustomTags([
            ...createMotionVariants(
                'SHAKE',
                'SRD_ShakingText: Shake subsequent characters; optional speed and maximum x/y displacement parameters.'
            ),
            ...createMotionVariants(
                'WAVE',
                'SRD_ShakingText: Animate subsequent characters vertically; optional speed and maximum displacement.'
            ),
            ...createMotionVariants(
                'SLIDE',
                'SRD_ShakingText: Animate subsequent characters horizontally; optional speed and maximum displacement.'
            ),
            createMotionTag(
                'CIRCLE',
                'SRD_ShakingText: Animate subsequent characters in a circle.'
            ),
            createMotionTag('RESETSHAKE', 'SRD_ShakingText: Reset character motion to normal.'),
            createMotionTag('RESETSHAKE', BRACKETED_MOTION_DESCRIPTION, 'withCustomParameter', '['),
        ]);
        return true;
    }
}
