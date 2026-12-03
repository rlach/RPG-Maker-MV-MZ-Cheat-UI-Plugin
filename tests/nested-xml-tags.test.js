import { expect, it } from 'vitest';
import glossarySource from './fixtures/rj243859-glossary-source.json';
import { TagManager } from '../cheat-engine/www/cheat/translate-engines/ai-engine/TagManager.js';
import { SCENE_GLOSSARY_PLUGIN_TAGS } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/SceneGlossaryTranslator.js';

it.each([
    glossarySource,
    '<SG説明:one<SG説明2:two>>',
    '<SG説明:one<SG説明:two>>',
    '<SG説明2:outer<SG説明:inner>>',
    '<SG説明:one<SG説明2:two<SG説明3:three>>>',
    '<SG説明:one\\N[1]\ntwo<SG説明2:three>>',
    '<SG説明:unclosed<SG説明2:two>',
])('preserves nested XML source and validates its transport: %s', (source) => {
    const manager = new TagManager(null);
    manager.setCustomTagConfigs(SCENE_GLOSSARY_PLUGIN_TAGS);
    const packed = manager.preprocessTags(source);
    const result = manager.postprocessTags(
        packed.preprocessedText,
        packed.tagCounts,
        packed.caseMap
    );
    expect(result.text).toBe(source);
    expect(result.valid).toBe(true);
});

it('restores translated nested values without leaking transport delimiters', () => {
    const manager = new TagManager(null);
    manager.setCustomTagConfigs(SCENE_GLOSSARY_PLUGIN_TAGS);
    const packed = manager.preprocessTags('<SG説明:outer<SG説明2:inner>>');
    const translated = packed.preprocessedText
        .replace('outer', 'translated outer')
        .replace('inner', 'translated inner');
    const result = manager.postprocessTags(translated, packed.tagCounts, packed.caseMap);
    expect(result.text).toBe('<SG説明:translated outer<SG説明2:translated inner>>');
    expect(result.valid).toBe(true);
});
