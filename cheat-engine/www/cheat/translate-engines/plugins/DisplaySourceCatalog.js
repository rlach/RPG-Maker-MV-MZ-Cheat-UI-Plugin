import { SourceTextCatalogTranslator } from './SourceTextCatalogTranslator.js';

/** A named presentation catalog used by existing translators for supplemental sources. */
export class DisplaySourceCatalog extends SourceTextCatalogTranslator {
    constructor(name, type) {
        super();
        this.name = name;
        this.type = type;
    }
    getPluginName() {
        return this.name;
    }
    getCacheType() {
        return this.type;
    }
}
