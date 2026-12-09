import { createItemTablePanel } from './createItemTablePanel.js';

export default createItemTablePanel({
    name: 'ItemSettingPanel',
    tableStateKey: 'items',
    getItems: () => $dataItems,
});
