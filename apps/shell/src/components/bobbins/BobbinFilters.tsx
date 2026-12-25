'use client'

import { useMemo } from 'react'
import { field, focusRing } from '@/lib/ui'
import { CATEGORIES } from './types'
import type { BobbinMetadata } from './types'

interface BobbinFiltersProps {
  searchQuery: string
  onSearchChange: (query: string) => void
  selectedCategory: string
  onCategoryChange: (category: string) => void
  filterMode: 'all' | 'installed' | 'available'
  onFilterModeChange: (mode: 'all' | 'installed' | 'available') => void
  sortBy: 'name' | 'author' | 'recent'
  onSortChange: (sort: 'name' | 'author' | 'recent') => void
  showStatusFilter?: boolean
  /** When provided, category pills are limited to categories that at least
   *  one of these bobbins declares — empty categories (e.g. import/export
   *  before any such bobbin ships) are hidden. Omit to show all. */
  bobbins?: BobbinMetadata[]
}

export function BobbinFilters({
  searchQuery,
  onSearchChange,
  selectedCategory,
  onCategoryChange,
  filterMode,
  onFilterModeChange,
  sortBy,
  onSortChange,
  showStatusFilter = true,
  bobbins,
}: BobbinFiltersProps) {
  const visibleCategories = useMemo(() => {
    if (!bobbins) return CATEGORIES
    const present = new Set(bobbins.map(b => b.category).filter(Boolean))
    return CATEGORIES.filter(cat => cat.id === 'all' || present.has(cat.id))
  }, [bobbins])

  return (
    <div className="space-y-4">
      {/* Category pills */}
      <div className="flex flex-wrap gap-2">
        {visibleCategories.map(cat => (
          <button
            key={cat.id}
            type="button"
            aria-pressed={selectedCategory === cat.id}
            onClick={() => onCategoryChange(cat.id)}
            className={`min-h-10 sm:min-h-8 px-3 text-sm rounded-full transition-colors ${focusRing} ${
              selectedCategory === cat.id
                ? 'bg-blue-600 text-white'
                : 'bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-300 border border-gray-200 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-700'
            }`}
          >
            {cat.label}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap gap-2">
        <input
          type="search"
          aria-label="Search bobbins"
          placeholder="Search bobbins"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          className={`${field} min-w-0 flex-1 basis-64`}
        />
        {showStatusFilter && (
          <select
            aria-label="Show"
            value={filterMode}
            onChange={(e) => onFilterModeChange(e.target.value as BobbinFiltersProps['filterMode'])}
            className={field}
          >
            <option value="all">All bobbins</option>
            <option value="installed">Installed</option>
            <option value="available">Not installed</option>
          </select>
        )}
        <select
          aria-label="Sort by"
          value={sortBy}
          onChange={(e) => onSortChange(e.target.value as BobbinFiltersProps['sortBy'])}
          className={field}
        >
          <option value="name">By name</option>
          <option value="author">By author</option>
          <option value="recent">Recently installed</option>
        </select>
      </div>
    </div>
  )
}
