import { Link } from 'react-router-dom'

import { Logo } from '@/components/Logo'
import {
  OPERATOR_ADDRESS_SHORT,
  OPERATOR_CUI,
  OPERATOR_NAME,
  OPERATOR_REG_COM,
} from '@/features/public/legal/operator'
import { NATIVE_BUILD, subscriptionSalesAllowed } from '@/lib/store-compliance'

const GROUPS = [
  {
    title: 'Programe',
    links: [
      { to: '/cursuri', label: 'Cursuri' },
      { to: '/activitati', label: 'Activități' },
      { to: '/tabere', label: 'Tabere' },
      { to: '/concursuri', label: 'Concursuri' },
    ],
  },
  {
    title: 'Echipă',
    links: [
      { to: '/antrenori', label: 'Antrenori' },
      { to: '/cluburi', label: 'Cluburi' },
      { to: '/harta', label: 'Hartă' },
    ],
  },
  {
    title: 'Companie',
    links: [
      { to: '/despre', label: 'Despre noi' },
      ...(!NATIVE_BUILD && subscriptionSalesAllowed()
        ? [{ to: '/preturi', label: 'Prețuri' }]
        : []),
      { to: '/contact', label: 'Contact' },
    ],
  },
  {
    title: 'Legal',
    links: [
      { to: '/termeni', label: 'Termeni' },
      { to: '/confidentialitate', label: 'Confidențialitate' },
    ],
  },
]

export function Footer() {
  const year = new Date().getFullYear()
  return (
    <footer className="border-border border-t">
      <div className="mx-auto grid max-w-7xl grid-cols-2 gap-x-6 gap-y-8 px-4 py-12 md:grid-cols-[1.4fr_repeat(4,1fr)] md:gap-10">
        <div className="col-span-2 space-y-3 md:col-span-1">
          <Logo />
          <p className="text-muted-foreground max-w-xs text-sm">
            Sport pentru copii în Timișoara — cursuri, tabere, concursuri și activități multi-sport,
            alături de antrenori și cluburi de încredere.
          </p>
        </div>
        {GROUPS.map((group) => (
          <div key={group.title} className="space-y-3">
            <h2 className="text-sm font-semibold">{group.title}</h2>
            <ul className="md:space-y-2">
              {group.links.map((link) => (
                <li key={link.to}>
                  <Link
                    to={link.to}
                    className="text-muted-foreground hover:text-foreground min-h-touch-target flex items-center text-sm transition-colors md:min-h-0 md:inline"
                  >
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="border-border/60 border-t">
        <div className="text-muted-foreground mx-auto max-w-7xl space-y-2 px-4 py-6 text-center text-sm">
          <p>© {year} Motion România. Toate drepturile rezervate.</p>
          <p className="text-xs">
            {OPERATOR_NAME} · CUI {OPERATOR_CUI} · {OPERATOR_REG_COM} · {OPERATOR_ADDRESS_SHORT} ·{' '}
            <a
              href="https://anpc.ro"
              target="_blank"
              rel="noreferrer"
              className="hover:text-foreground min-h-touch-target min-w-touch-target inline-flex items-center justify-center underline underline-offset-4"
            >
              ANPC
            </a>{' '}
            ·{' '}
            <Link
              to="/confidentialitate#cookie-uri"
              className="hover:text-foreground min-h-touch-target inline-flex items-center underline underline-offset-4"
            >
              Cookie-uri
            </Link>
          </p>
        </div>
      </div>
    </footer>
  )
}
