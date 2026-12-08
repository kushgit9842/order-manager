const defaults = { brand: 'Order Manager', owner: 'Owner', greeting: 'Order overview', catalogNotes: [] };
const idPattern = /^[a-z0-9-]{1,80}$/i;
const isText = (value, limit) => typeof value === 'string' && value.trim().length > 0 && value.length <= limit;

export function parseWorkspace(raw = '{}') {
  const { brand = defaults.brand, owner = defaults.owner, greeting = defaults.greeting,
    catalogNotes = defaults.catalogNotes, catalog = [] } = JSON.parse(raw);
  if (![brand, owner, greeting].every(value => isText(value, 100)) ||
      !Array.isArray(catalogNotes) || !catalogNotes.every(note => isText(note, 300)) ||
      !Array.isArray(catalog) || !catalog.every(item => item && typeof item.id === 'string' && idPattern.test(item.id) &&
        isText(item.name, 120) && isText(item.category, 60) && Number.isInteger(item.price) &&
        item.price > 0 && item.price <= 100_000_000)) {
    throw new Error('Workspace settings are invalid.');
  }
  return { profile: { brand, owner, greeting, catalogNotes }, catalog };
}

export const insertCatalogItem = `INSERT INTO services (id, category, name, price)
  VALUES (?, ?, ?, ?) ON CONFLICT (id) DO NOTHING`;

export function catalogItemParameters({ id, category, name, price }) {
  return [id, category, name, price];
}
