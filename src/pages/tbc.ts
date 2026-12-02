// The panel on a TridentBackendConfig: the backend it became, drawn as the
// same card the Backends page draws -- or, when it became none, why not.

import { inventory } from '../model/inventory.js';
import type { TridentBackendConfig } from '../model/trident.js';
import { backendCard } from '../ui/backend-card.js';
import { byId, replace } from '../ui/dom.js';
import { loadLists, start } from '../ui/page.js';
import { nothing } from '../ui/parts.js';

start('panel', async (ctx) => {
    const host = byId('panel');
    const tbc = (await k8sdockside.object()) as unknown as TridentBackendConfig;
    const lists = await loadLists(['backends', 'volumes', 'snapshots', 'pvs', 'publications']);
    lists.configs = [tbc];
    const inv = inventory(lists);
    const view = inv.backends.find((b) => b.tbc?.metadata.uid === tbc.metadata.uid && b.tbc?.metadata.name === tbc.metadata.name);
    if (!view) {
        replace(host, nothing('Trident has not read this config yet.'));
        return;
    }
    const node = backendCard(view, ctx);
    node.style.boxShadow = 'none';
    replace(host, node);
});
