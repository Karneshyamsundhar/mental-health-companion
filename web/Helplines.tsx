import type { Helpline } from './api.ts';

/** If the list could not be loaded, the most important contacts are still shown. */
const FALLBACK: Helpline[] = [
  { region: 'India', name: 'Tele MANAS (24/7, free)', contact: '14416', href: 'tel:14416' },
  {
    region: 'Other countries',
    name: 'Find A Helpline',
    contact: 'findahelpline.com',
    href: 'https://findahelpline.com',
  },
];

export function Helplines({ items }: { items: Helpline[] }) {
  return (
    <ul className="helplines">
      {(items.length ? items : FALLBACK).map((line) => (
        <li key={line.href}>
          <span>
            {line.name}
            <small>{line.region}</small>
          </span>
          <a
            href={line.href}
            {...(line.href.startsWith('http') && { target: '_blank', rel: 'noreferrer' })}
          >
            {line.contact}
          </a>
        </li>
      ))}
    </ul>
  );
}
