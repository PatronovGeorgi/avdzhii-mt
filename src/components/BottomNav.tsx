import { CalendarDays, MapPin, User } from 'lucide-react';

export type Tab = 'calendar' | 'distribution' | 'grounds' | 'profile';

const items: { key: Tab; label: string; icon: typeof CalendarDays }[] = [
  { key: 'calendar', label: 'Календар', icon: CalendarDays },
  { key: 'distribution', label: 'Разпределение', icon: CalendarDays },
  { key: 'grounds', label: 'Мерии', icon: MapPin },
  { key: 'profile', label: 'Профил', icon: User },
];

export default function BottomNav({
  active,
  onChange,
}: {
  active: Tab;
  onChange: (tab: Tab) => void;
}) {
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-stone-200 bg-cream-50/95 pb-safe backdrop-blur">
      <div className="mx-auto flex max-w-lg">
        {items.map(({ key, label, icon: Icon }) => {
          const isActive = active === key;
          return (
            <button
              key={key}
              onClick={() => onChange(key)}
              className={`flex flex-1 flex-col items-center gap-0.5 pt-3 transition ${
                isActive ? 'text-forest-700' : 'text-stone-400'
              }`}
            >
              <Icon className="h-5 w-5" strokeWidth={isActive ? 2.4 : 2} />
              <span className="text-[11px] font-semibold">{label}</span>
              <span
                className={`mt-1 h-1 w-8 rounded-full transition ${
                  isActive ? 'bg-forest-600' : 'bg-transparent'
                }`}
              />
            </button>
          );
        })}
      </div>
    </nav>
  );
}
