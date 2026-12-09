import { createItemTablePanel } from './createItemTablePanel.js';

export default createItemTablePanel({
    name: 'WeaponSettingPanel',
    tableStateKey: 'weapons',
    getItems: () => $dataWeapons,
});
