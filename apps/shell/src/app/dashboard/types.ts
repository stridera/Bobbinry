export interface Project {
  id: string
  name: string
  description: string | null
  coverImage: string | null
  shortUrl: string | null
  isArchived: boolean
  createdAt: string
  updatedAt: string
  /** Manuscript chapters, and how many of them are published. */
  chapterCount?: number
  publishedCount?: number
}

export interface Collection {
  id: string
  name: string
  description: string | null
  coverImage: string | null
  colorTheme: string | null
  projects: Project[]
}

export interface CollectionInfo {
  id: string
  name: string
}
