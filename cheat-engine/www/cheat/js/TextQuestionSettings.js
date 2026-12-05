import { ensureRootWindowStateValue, notifyRootWindowEvent } from './RootWindowState.js';
import { getUnifiedSetting, setUnifiedSetting } from './UnifiedSettings.js';

export const TEXT_QUESTION_SETTINGS_EVENT = 'cheat:text-question-settings';

function getSettings() {
    return ensureRootWindowStateValue('__CHEAT_TEXT_QUESTION_SETTINGS__', () => ({
        showAnswers: getUnifiedSetting('showTextQuestionAnswers', false) === true,
    }));
}

export function getShowTextQuestionAnswers() {
    return getSettings().showAnswers;
}

export function setShowTextQuestionAnswers(enabled) {
    setUnifiedSetting('showTextQuestionAnswers', enabled);
    getSettings().showAnswers = enabled;
    notifyRootWindowEvent(TEXT_QUESTION_SETTINGS_EVENT, enabled);
}
