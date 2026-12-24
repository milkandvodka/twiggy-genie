/** The dataset lists every version of a dish as a dish of its own: "Masala Dosa", "Masala Dosa (Large)". People see one dish with options. */
interface Version { id: string; name: string; price: number; spice_level: number; eta_minutes?: number; rating?: number }

export const baseName = (name: string) => name.split(' (')[0];
/** "Prawn Curry (Coastal) (Large)" is the "Coastal, Large" one. */
const label = (name: string) => name.split(' (').slice(1).map(s => s.replace(')', '')).join(', ') || 'Standard';

/** Groups the dishes of one restaurant. The first version of each dish is the best match, so it is the one picked beforehand. */
export function oneCardPerDish<T extends Version>(dishes: T[]) {
  return [...Map.groupBy(dishes, d => baseName(d.name))].map(([name, versions]) => {
    // Same words, price, spice and time: nothing to choose between, so only the better rated one stays.
    const distinct = Map.groupBy(versions, v => JSON.stringify([label(v.name), v.price, v.spice_level, v.eta_minutes]));
    const kept = [...distinct.values()].map(same => same.reduce((a, b) => ((b.rating ?? 0) > (a.rating ?? 0) ? b : a)));
    return { name, pick: kept[0].id, options: kept.map(v => ({ ...v, label: label(v.name) })).sort((a, b) => a.price - b.price) };
  });
}
