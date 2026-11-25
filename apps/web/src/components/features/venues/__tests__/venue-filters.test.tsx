import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => '/',
  useSearchParams: () => new URLSearchParams(),
}))

import { VenueFilters } from '@/components/features/venues/venue-filters'
import { DEFAULT_CATALOG_QUERY, type CatalogQuery } from '@/lib/venues/query'

const taxonomy = { types: [], tags: [], features: [] }
const renderFilters = (initial: Partial<CatalogQuery> = {}) =>
  render(<VenueFilters initial={{ ...DEFAULT_CATALOG_QUERY, ...initial }} taxonomy={taxonomy} />)

describe('VenueFilters (мобільна панель)', () => {
  it('кнопка «Фільтри» розкриває панель і показує кількість активних', () => {
    renderFilters({ minCheck: 100, maxCheck: 300 })
    const toggle = screen.getByRole('button', { name: /Фільтри \(2\)/ })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(document.getElementById('venue-filters-panel')).toHaveClass('hidden')
    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(document.getElementById('venue-filters-panel')).toHaveClass('grid')
  })

  it('без активних фільтрів лічильника немає', () => {
    renderFilters()
    expect(screen.getByRole('button', { name: /^Фільтри/ })).not.toHaveTextContent('(')
  })
})
