import { createItemTablePanel } from './createItemTablePanel.js';

export default createItemTablePanel({
    name: 'ArmorSettingPanel',
    tableStateKey: 'armors',
    getItems: () => $dataArmors,
});
