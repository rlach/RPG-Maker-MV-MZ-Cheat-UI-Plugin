import { PREDEFINED_NAME_PATTERNS } from '../js/translation-runtime/NamePatterns.js';

export default {
    name: 'NamePatternPicker',
    props: { modelValue: Boolean },
    emits: ['update:modelValue', 'select'],
    data: () => ({ predefinedNamePatterns: PREDEFINED_NAME_PATTERNS }),
    methods: {
        selectNamePattern(pattern) {
            this.$emit('select', pattern);
            this.$emit('update:modelValue', false);
        },
    },
    template: `
    <v-dialog :model-value="modelValue" @update:model-value="$emit('update:modelValue', $event)" max-width="860">
        <v-card>
            <v-card-title class="text-subtitle-1 font-weight-bold">
                Select name pattern
            </v-card-title>
            <v-card-text>
                <div class="text-caption mb-3">
                    Patterns are used case-insensitively. Capture group 1 must be the character name.
                </div>
                <v-table density="compact">
                    <thead>
                        <tr>
                            <th class="text-left caption text-white" style="width: 40%;">Pattern</th>
                            <th class="text-left caption text-white">Example</th>
                            <th class="text-right caption text-white" style="width: 92px;"></th>
                        </tr>
                    </thead>
                    <tbody>
                        <tr v-for="item in predefinedNamePatterns" :key="item.pattern">
                            <td>
                                <pre class="text-caption mb-0" style="white-space: pre-wrap;">{{ item.pattern }}</pre>
                            </td>
                            <td>
                                <pre class="text-caption mb-0" style="white-space: pre-wrap;">{{ item.example }}</pre>
                            </td>
                            <td class="text-right">
                                <v-btn size="x-small" color="primary" @click="selectNamePattern(item.pattern)">
                                    Use
                                </v-btn>
                            </td>
                        </tr>
                    </tbody>
                </v-table>
            </v-card-text>
            <v-card-actions>
                <v-spacer></v-spacer>
                <v-btn variant="text" @click="$emit('update:modelValue', false)">Close</v-btn>
            </v-card-actions>
        </v-card>
    </v-dialog>
`,
};
