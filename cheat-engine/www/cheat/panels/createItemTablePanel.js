import ItemTableTab from './ItemTableTab.js';

export function createItemTablePanel({ name, tableStateKey, getItems }) {
    return {
        name,

        components: {
            ItemTableTab,
        },

        template: `
<v-card flat class="ma-0 pa-0 fill-height">
    <item-table-tab
        table-state-key="${tableStateKey}"
        class="fill-height"
        :items="items"
        :headers="headers"
        :as-table-data="convertToTableData"
        :searchable-attrs="['name', 'desc']">

    </item-table-tab>
</v-card>
        `,

        data() {
            return {
                items: [],

                headers: [
                    {
                        text: 'Id',
                        value: 'id',
                    },
                    {
                        text: 'Name',
                        value: 'name',
                    },
                    {
                        text: 'Description',
                        value: 'desc',
                    },
                ],
            };
        },

        created() {
            this.initializeVariables();
        },

        methods: {
            initializeVariables() {
                this.items = getItems();
            },

            convertToTableData(item) {
                return {
                    id: item.id,
                    name: item.name,
                    desc: item.description,
                };
            },
        },
    };
}
