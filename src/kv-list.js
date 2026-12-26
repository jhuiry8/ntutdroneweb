// KV list() returns at most 1000 keys per call; this follows the cursor until every key is read.
export async function listKvKeys(kv, prefix) {
    const names = [];
    let cursor;
    for (;;) {
        const page = await kv.list(cursor ? { prefix, cursor } : { prefix });
        names.push(...page.keys.map(key => key.name));
        if (page.list_complete !== false || !page.cursor) break;
        cursor = page.cursor;
    }
    return names;
}
