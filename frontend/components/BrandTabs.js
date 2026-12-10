import { formatCount } from '@/lib/format';

// Brand tabs at the top: "All brands" + one tab per brand the dialer sent. Clicking one shows only its calls.
export default function BrandTabs({ brands = [], active, onSelect }) {
    if (!brands.length) return null;
    const total = brands.reduce((n, b) => n + b.count, 0);
    const isActive = (value) => String(active || '').trim().toLowerCase() === String(value).trim().toLowerCase();

    return (
        <nav className="brand-tabs" aria-label="Brands">
            <button aria-pressed={!active} onClick={() => onSelect('')}>
                All brands <span className="n">{formatCount(total)}</span>
            </button>
            {brands.map((b) => (
                <button key={b.value} aria-pressed={isActive(b.value)} onClick={() => onSelect(isActive(b.value) ? '' : b.value)}>
                    {b.name} <span className="n">{formatCount(b.count)}</span>
                </button>
            ))}
        </nav>
    );
}