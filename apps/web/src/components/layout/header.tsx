'use client'

import { useState } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useUser } from '@/components/providers/user-provider'
import { UserMenu } from '@/components/layout/user-menu'
import { NotificationBell } from '@/components/layout/notification-bell'

const NAV = [
  { href: '/', label: 'Каталог' },
  { href: '/about', label: 'Про нас' },
  { href: '/top', label: 'Топ' },
  { href: '/news', label: 'Новини' },
  { href: '/hangouts', label: 'Зустрічі' },
]

export function Header() {
  const { user } = useUser()
  const router = useRouter()
  const pathname = usePathname()
  const [menuOpen, setMenuOpen] = useState(false)

  // Після переходу на іншу сторінку мобільна панель закривається (шапка персистить між роутами)
  const [prevPath, setPrevPath] = useState(pathname)
  if (prevPath !== pathname) {
    setPrevPath(pathname)
    setMenuOpen(false)
  }

  return (
    <header className="border-b border-line bg-surface">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-5 gap-y-3 px-4 py-3">
        <Link href="/" className="shrink-0 font-display text-base font-bold text-amber-500">Пиячок</Link>
        <nav
          id="main-nav"
          aria-label="Головна навігація"
          className={`${menuOpen ? 'flex' : 'hidden'} order-last w-full flex-col gap-3 text-sm md:order-none md:flex md:w-auto md:flex-row md:gap-4`}
        >
          {NAV.map((item) => {
            const active = pathname === item.href
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={`border-b-2 pb-0.5 transition-colors max-md:w-fit ${
                  active ? 'border-amber-500 text-ink' : 'border-transparent text-muted hover:text-amber-400'
                }`}
              >
                {item.label}
              </Link>
            )
          })}
        </nav>
        <form
          className={`${menuOpen ? 'block' : 'hidden'} order-last w-full md:order-none md:ml-auto md:block md:w-auto`}
          onSubmit={(e) => {
            e.preventDefault()
            const q = new FormData(e.currentTarget).get('q')
            router.push(`/?q=${encodeURIComponent(String(q ?? ''))}`)
          }}
        >
          <input
            name="q"
            placeholder="Пошук закладів…"
            aria-label="Пошук закладів"
            className="w-full rounded-full md:w-56 border border-strong bg-bg px-4 py-1.5 text-sm text-ink placeholder:text-faint focus:border-amber-500 focus:outline-none"
          />
        </form>
        <div className="ml-auto flex items-center gap-2 sm:gap-3 md:ml-0 md:gap-5">
        {user && <NotificationBell />}
        {user ? <UserMenu /> : (
          // Посилання, а не Link>Button: <button> всередині <a> — невалідний HTML.
          // Класи — як primary-кнопка (sm).
          <Link
            href="/auth/login"
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-amber-500 px-4 py-1.5 text-[13px] font-medium text-espresso transition-colors hover:bg-amber-400"
          >
            Увійти
          </Link>
        )}
        <button
          type="button"
          aria-label="Меню"
          aria-expanded={menuOpen}
          aria-controls="main-nav"
          onClick={() => setMenuOpen((o) => !o)}
          onKeyDown={(e) => e.key === 'Escape' && setMenuOpen(false)}
          className="rounded-lg border border-strong px-2.5 py-1 text-lg leading-none text-ink hover:bg-raised md:hidden"
        >
          {menuOpen ? '✕' : '☰'}
        </button>
        </div>
      </div>
    </header>
  )
}
