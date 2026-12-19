import { NotificationBell } from '@/features/notifications/NotificationBell'
import * as React from 'react'
import { Link, NavLink, useNavigate } from 'react-router-dom'
import { LayoutDashboard, LogOut, Menu, UserRound } from 'lucide-react'

import { Logo } from '@/components/Logo'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet'
import { useAuth } from '@/lib/auth-context'
import { signOut, type Role } from '@/api/auth'
import { cn } from '@/lib/utils'
import { publicNavigation } from '@/layout/navigation'
import { ThemeToggle } from '@/components/theme/ThemeToggle'
import { useActingAs } from '@/features/own-club/use-acting-as'

function initials(name: string) {
  return name
    .split(' ')
    .map((w) => w[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase()
}

function roleLinks(role: Role, ownsClub: boolean) {
  const links: { to: string; label: string }[] = [{ to: '/account', label: 'Contul meu' }]
  if (role === 'COACH' || role === 'ADMIN') links.push({ to: '/coach', label: 'Panou antrenor' })
  if (role === 'CLUB' || ownsClub) links.push({ to: '/club', label: 'Panou club' })
  if (role === 'ADMIN') links.push({ to: '/admin', label: 'Administrare' })
  return links
}

export function Header() {
  const { user } = useAuth()
  const { canSwitch } = useActingAs()
  const navigate = useNavigate()
  const [scrolled, setScrolled] = React.useState(
    () => typeof window !== 'undefined' && window.scrollY > 8,
  )
  const [open, setOpen] = React.useState(false)

  React.useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8)
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  const onLogout = async () => {
    setOpen(false)
    await signOut()
    navigate('/')
  }

  return (
    <header
      className={cn(
        'sticky top-0 z-40 w-full border-b transition-colors',
        scrolled
          ? 'bg-background/85 supports-[backdrop-filter]:bg-background/70 border-border backdrop-blur'
          : 'border-transparent bg-transparent',
      )}
    >
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-1 px-3 sm:gap-3 sm:px-4">
        <Link to="/" aria-label="Acasă" className="flex min-h-touch-target min-w-touch-target shrink-0 items-center">
          <Logo className={user ? 'max-[370px]:[&>span:last-child]:hidden' : undefined} />
        </Link>

        <nav
          className="ml-2 hidden flex-1 items-center gap-1 xl:flex"
          aria-label="Navigare principală"
        >
          {publicNavigation.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                cn(
                  'hover:bg-accent hover:text-accent-foreground rounded-md px-2 py-2 text-sm font-medium whitespace-nowrap transition-colors 2xl:px-3',
                  isActive ? 'text-primary' : 'text-muted-foreground',
                )
              }
            >
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-1">
          {user?.id && <NotificationBell user={user} />}
          <ThemeToggle />
        </div>

        <div className="hidden items-center gap-2 xl:flex">
          {user ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  className="hover:bg-accent flex items-center gap-2 rounded-full border py-1 pr-3 pl-1 transition-colors"
                  aria-label={user.name}
                >
                  <span className="bg-primary grid size-8 place-items-center rounded-full text-xs font-bold text-white">
                    {initials(user.name)}
                  </span>
                  <span className="max-w-24 truncate text-sm font-medium">
                    {user.name.split(' ')[0]}
                  </span>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel>
                  <div className="font-semibold">{user.name}</div>
                  <div className="text-muted-foreground truncate text-xs font-normal">
                    {user.email}
                  </div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                {roleLinks(user.role, canSwitch).map((l) => (
                  <DropdownMenuItem key={l.to} asChild>
                    <Link to={l.to}>
                      {l.to === '/account' ? <UserRound /> : <LayoutDashboard />}
                      {l.label}
                    </Link>
                  </DropdownMenuItem>
                ))}
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onClick={onLogout}>
                  <LogOut /> Deconectare
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <>
              <Button variant="ghost" asChild>
                <Link to="/login">Autentificare</Link>
              </Button>
              <Link to="/signup" className="btn-cta btn-cta--primary px-5 py-2 text-sm">
                Înregistrare
              </Link>
            </>
          )}
        </div>

        <Sheet open={open} onOpenChange={setOpen}>
          <SheetTrigger asChild>
            <Button variant="ghost" size="icon" className="xl:hidden" aria-label="Meniu">
              <Menu />
            </Button>
          </SheetTrigger>
          <SheetContent side="right" className="w-72">
            <SheetHeader>
              <SheetTitle className="text-left">
                <Logo />
              </SheetTitle>
              <SheetDescription className="sr-only">
                {user
                  ? 'Navighează pe site, deschide contul tău sau deconectează-te.'
                  : 'Navighează pe site, autentifică-te sau creează un cont.'}
              </SheetDescription>
            </SheetHeader>
            {user && (
              <div className="bg-muted mx-4 flex items-center gap-3 rounded-2xl p-3">
                <span className="bg-primary grid size-9 place-items-center rounded-full text-xs font-bold text-white">
                  {initials(user.name)}
                </span>
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold">{user.name}</div>
                  <div className="text-muted-foreground truncate text-xs">{user.email}</div>
                </div>
              </div>
            )}
            <nav className="flex flex-col gap-1 px-2">
              {publicNavigation.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  onClick={() => setOpen(false)}
                  className={({ isActive }) =>
                    cn(
                      'min-h-touch-target flex items-center rounded-md px-3 text-sm font-medium transition-colors',
                      isActive
                        ? 'bg-primary/10 text-primary'
                        : 'text-foreground hover:bg-accent hover:text-accent-foreground',
                    )
                  }
                >
                  {item.label}
                </NavLink>
              ))}
            </nav>
            <div className="mt-auto flex flex-col gap-2 p-4">
              {user ? (
                <>
                  {roleLinks(user.role, canSwitch).map((l) => (
                    <SheetClose asChild key={l.to}>
                      <Button variant="outline" asChild>
                        <Link to={l.to}>{l.label}</Link>
                      </Button>
                    </SheetClose>
                  ))}
                  <Button variant="ghost" className="text-destructive" onClick={onLogout}>
                    <LogOut /> Deconectare
                  </Button>
                </>
              ) : (
                <>
                  <SheetClose asChild>
                    <Button variant="outline" asChild>
                      <Link to="/login">Autentificare</Link>
                    </Button>
                  </SheetClose>
                  <SheetClose asChild>
                    <Link to="/signup" className="btn-cta btn-cta--primary w-full">
                      Înregistrare
                    </Link>
                  </SheetClose>
                </>
              )}
            </div>
          </SheetContent>
        </Sheet>
      </div>
    </header>
  )
}
