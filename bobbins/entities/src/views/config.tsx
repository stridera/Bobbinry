/**
 * Configuration View
 *
 * Visual interface for creating and managing entity types
 *
 * TODO: Implement features:
 * - Template selection screen with grid of available templates
 * - Template preview modal showing fields and layout
 * - "Use Template" / "Create from Scratch" flow
 * - Field builder with drag-and-drop
 * - Layout designer with live preview
 * - Save functionality that writes to entity_type_definitions table
 */

import { Menu, MenuItem, MenuSeparator, ChevronLeftIcon, MoreIcon, PlusIcon } from '@bobbinry/ui-components'
import { newEntryLabel } from '../labels'
import { useState, useEffect, useCallback, useRef } from 'react'
import type { BobbinrySDK } from '@bobbinry/sdk'
import { Toast, ToastContainer } from '@bobbinry/ui-components'
import { templates } from '../templates'
import { getTypeId, normalizeTypeConfig } from '../types'
import type { EntityTemplate, EntityTypeDefinition, FieldDefinition, FieldType, EditorLayout, ListLayout, VariantAxis, VariantInherit } from '../types'
import { GALLERY_INHERIT_KEY, inheritModeFor } from '../variants'
import { TemplatePreviewModal } from '../components/TemplatePreviewModal'
import { FieldBuilder } from '../components/FieldBuilder'
import { LayoutDesigner } from '../components/LayoutDesigner'

/**
 * Pin the current effective inheritance for every versionable field.
 *
 * Read paths treat a missing key as "use the default", and the gallery's
 * default is `forward`. Writing the map dense means the defaults in force when
 * the author last looked at this type are frozen in — a later change to what
 * the default *is* can never silently move a type someone has already
 * configured. Keys for fields that are no longer versionable are pruned.
 */
function denseInheritance(
  current: Record<string, VariantInherit>,
  versionableBaseFields: string[],
  customFields: FieldDefinition[],
  variantAxis: VariantAxis | null
): Record<string, VariantInherit> {
  if (variantAxis?.kind !== 'ordered') return {}
  const config = { versionableBaseFields, customFields, variantAxis, variantInheritance: current }
  const out: Record<string, VariantInherit> = {}
  for (const name of inheritableFieldNames(versionableBaseFields, customFields)) {
    out[name] = inheritModeFor(config, name)
  }
  return out
}

/**
 * Field names that get an inheritance control: versionable base fields and
 * versionable custom fields, with the gallery triple collapsed to its one
 * canonical key.
 */
function inheritableFieldNames(
  versionableBaseFields: string[],
  customFields: FieldDefinition[]
): string[] {
  const names: string[] = []
  for (const name of versionableBaseFields) {
    // image_url stands in for the whole gallery, under its canonical key.
    names.push(name === 'image_url' ? GALLERY_INHERIT_KEY : name)
  }
  for (const f of customFields) {
    if (f.versionable) names.push(f.name)
  }
  return Array.from(new Set(names))
}

/**
 * The icon a type gets when nobody picked one. Treated as "unset" on template
 * sync: a type seeded with the generic clipboard never chose it, so adopting
 * the template's real icon is a fix, not an overwrite of the author's choice.
 */
const DEFAULT_TYPE_ICON = '📋'

/** Check if an entity type needs syncing with its source template (version-based) */
function typeNeedsTemplateSync(type: EntityTypeDefinition, apiTemplates: any[]): boolean {
  const templateId = type.templateId
  if (!templateId) return false

  // Find the template in API templates by share_id or old-style template id
  const apiTemplate = apiTemplates.find(t => t.share_id === templateId || `template-${t.share_id?.replace('official-', '')}` === templateId)
  if (!apiTemplate) {
    // Fallback: check hardcoded templates
    const builtIn = templates.find(t => t.id === templateId || t.shareId === templateId)
    if (!builtIn) return false
    const typeVersion = (type as any).template_version || (type as any).templateVersion || 0
    return builtIn.version > typeVersion
  }

  const typeVersion = (type as any).template_version || (type as any).templateVersion || 0
  return (apiTemplate.version || 1) > typeVersion
}

/** Detect structural changes between old and new field definitions */
function detectFieldChanges(
  original: FieldDefinition[],
  updated: FieldDefinition[]
): {
  hasChanges: boolean
  typeChanges: Array<{ fieldName: string; fieldLabel: string; oldType: FieldType; newType: FieldType }>
  added: string[]
  removed: string[]
} {
  const typeChanges: Array<{ fieldName: string; fieldLabel: string; oldType: FieldType; newType: FieldType }> = []
  const originalNames = new Set(original.map(f => f.name))
  const updatedNames = new Set(updated.map(f => f.name))

  for (const updatedField of updated) {
    const originalField = original.find(f => f.name === updatedField.name)
    if (originalField && originalField.type !== updatedField.type) {
      typeChanges.push({
        fieldName: updatedField.name,
        fieldLabel: updatedField.label,
        oldType: originalField.type,
        newType: updatedField.type,
      })
    }
  }

  const added = updated.filter(f => !originalNames.has(f.name)).map(f => f.name)
  const removed = original.filter(f => !updatedNames.has(f.name)).map(f => f.name)

  return {
    hasChanges: typeChanges.length > 0 || added.length > 0 || removed.length > 0,
    typeChanges,
    added,
    removed,
  }
}

interface ConfigViewProps {
  projectId: string
  bobbinId: string
  viewId: string
  sdk: BobbinrySDK
  metadata?: Record<string, any>
}

export default function ConfigView({ projectId, sdk, metadata }: ConfigViewProps) {
  const [entityTypes, setEntityTypes] = useState<EntityTypeDefinition[]>([])
  const [selectedTemplate, setSelectedTemplate] = useState<EntityTemplate | null>(null)
  const [showTemplateSelector, setShowTemplateSelector] = useState(true)
  const [previewTemplate, setPreviewTemplate] = useState<EntityTemplate | null>(null)
  const [apiTemplates, setApiTemplates] = useState<any[]>([])
  const [publishingType, setPublishingType] = useState<EntityTypeDefinition | null>(null)
  const [importId, setImportId] = useState('')
  const [showImportInput, setShowImportInput] = useState(false)
  const [importLoading, setImportLoading] = useState(false)
  
  // Toast state
  const [toast, setToast] = useState<{ message: string; variant: 'success' | 'danger' } | null>(null)
  const dismissToast = useCallback(() => setToast(null), [])

  // Editing state — null means creating new, string means editing existing
  const [editingTypeId, setEditingTypeId] = useState<string | null>(null)

  // Customization state
  const [customFields, setCustomFields] = useState<FieldDefinition[]>([])
  const [entityLabel, setEntityLabel] = useState('')
  const [entityIcon, setEntityIcon] = useState('')
  const [editorLayout, setEditorLayout] = useState<EditorLayout>({
    template: 'compact-card',
    imagePosition: 'top-right',
    imageSize: 'medium',
    headerFields: ['name'],
    sections: []
  })
  const [listLayout, setListLayout] = useState<ListLayout>({
    display: 'grid',
    cardSize: 'medium',
    showFields: ['name', 'description']
  })
  const [variantAxis, setVariantAxis] = useState<VariantAxis | null>(null)
  // Raw text while the presets input has focus; committed (split on commas) on blur.
  const [presetsDraft, setPresetsDraft] = useState<string | null>(null)
  const [versionableBaseFields, setVersionableBaseFields] = useState<string[]>([])
  // Per-field `base` | `forward`, keyed by field name; the gallery triple shares
  // the canonical key `images`. Stored sparse on read, dense on save (see
  // `denseInheritance`), so a default can never silently shift under a type
  // the author has already touched.
  const [variantInheritance, setVariantInheritance] = useState<Record<string, VariantInherit>>({})

  useEffect(() => {
    loadEntityTypes()
    loadApiTemplates()
  }, [projectId])

  // Auto-edit a specific entity type when navigated with editTypeId metadata
  useEffect(() => {
    if (metadata?.editTypeId && entityTypes.length > 0) {
      const type = entityTypes.find(t => getTypeId(t) === metadata.editTypeId)
      if (type) {
        handleEditType(type)
      }
    }
  }, [metadata?.editTypeId, entityTypes])

  function navigateToNewEntity(typeId: string, type: EntityTypeDefinition) {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('bobbinry:navigate', {
        detail: {
          entityType: typeId,
          entityId: 'new',
          bobbinId: 'entities',
          metadata: {
            view: 'entity-editor',
            isNew: true,
            typeId,
            typeLabel: type.label,
            typeIcon: type.icon
          }
        }
      }))
    }
  }

  function navigateToEntityList(typeId: string, type: EntityTypeDefinition) {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('bobbinry:navigate', {
        detail: {
          entityType: typeId,
          entityId: 'list',
          bobbinId: 'entities',
          metadata: {
            view: 'entity-list',
            typeId,
            typeLabel: type.label,
            typeIcon: type.icon
          }
        }
      }))
    }
  }

  async function loadEntityTypes() {
    try {
      console.log('[ConfigView] Loading entity types for project:', projectId)

      const result = await sdk.entities.query({ collection: 'entity_type_definitions' })
      const normalized = result.data.map((t: any) => normalizeTypeConfig(t))
      setEntityTypes(normalized)
      console.log('[ConfigView] Loaded entity types:', normalized)
    } catch (error) {
      console.error('[ConfigView] Error loading entity types:', error)
    }
  }

  async function loadApiTemplates() {
    try {
      const result = await sdk.templates.list({ limit: 100 })
      setApiTemplates(result.templates || [])
    } catch (error) {
      console.error('[ConfigView] Failed to load API templates:', error)
    }
  }

  function apiTemplateToEntityTemplate(t: any): EntityTemplate {
    // For official templates, the hardcoded TypeScript template definitions
    // are the source of truth — the API seeds only version/label metadata, and
    // any custom_fields stored in the DB may be stale (from an older seed
    // generation that saved content before the versionable flag existed).
    // Always prefer the built-in content when it's an official template.
    const shareId = t.share_id
    let customFields = t.custom_fields || []
    let editorLayout = t.editor_layout
    let listLayout = t.list_layout
    let subtitleFields = t.subtitle_fields || []
    let versionableBaseFields = t.versionable_base_fields || []

    let variantAxis: EntityTemplate['variantAxis']
    if (t.variant_axis && typeof t.variant_axis === 'object') variantAxis = t.variant_axis
    let variantInheritance: EntityTemplate['variantInheritance']
    if (t.variant_inheritance && typeof t.variant_inheritance === 'object') variantInheritance = t.variant_inheritance

    if (t.official) {
      const builtIn = templates.find(bt => bt.shareId === shareId)
      if (builtIn) {
        customFields = builtIn.customFields
        editorLayout = builtIn.editorLayout
        listLayout = builtIn.listLayout
        subtitleFields = builtIn.subtitleFields
        versionableBaseFields = builtIn.versionableBaseFields ?? []
        variantAxis = builtIn.variantAxis
        variantInheritance = builtIn.variantInheritance
      }
    }

    const result: EntityTemplate = {
      id: shareId,
      shareId,
      version: t.version || 1,
      label: t.label,
      icon: t.icon,
      description: t.description,
      tags: t.tags || [],
      baseFields: t.base_fields || ['name', 'description', 'image_url', 'tags'],
      versionableBaseFields,
      customFields,
      editorLayout,
      listLayout,
      subtitleFields,
    }
    if (variantAxis) result.variantAxis = variantAxis
    if (variantInheritance) result.variantInheritance = variantInheritance
    return result
  }

  async function handlePublishAsTemplate(type: EntityTypeDefinition) {
    // Block publishing unmodified official templates
    if (type.templateId) {
      const officialMatch = templates.find(t => t.shareId === type.templateId)
      if (officialMatch) {
        const fieldsMatch = JSON.stringify(type.customFields.map(f => f.name).sort()) ===
          JSON.stringify(officialMatch.customFields.map(f => f.name).sort())
        if (fieldsMatch && type.customFields.length === officialMatch.customFields.length) {
          setToast({
            message: 'This is an unmodified official template. Customize it before publishing.',
            variant: 'danger'
          })
          return
        }
      }
    }

    try {
      const result = await sdk.templates.publish({
        label: type.label,
        icon: type.icon,
        description: `${type.label} entity type`,
        tags: [],
        custom_fields: type.customFields,
        editor_layout: type.editorLayout,
        list_layout: type.listLayout,
        subtitle_fields: type.subtitleFields || [],
        base_fields: type.baseFields,
        versionable_base_fields: type.versionableBaseFields ?? [],
      })
      // Copy share ID to clipboard
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(result.share_id)
        setToast({
          message: `Shared! ID copied to clipboard: ${result.share_id}`,
          variant: 'success'
        })
      } else {
        setToast({
          message: `Shared! Share this ID: ${result.share_id}`,
          variant: 'success'
        })
      }
      await loadApiTemplates()
    } catch (error: any) {
      setToast({ message: error.message || 'Failed to publish template', variant: 'danger' })
    }
  }

  async function handleImportById() {
    const id = importId.trim()
    if (!id) return
    setImportLoading(true)
    try {
      const result = await sdk.templates.get(id)
      if (!result || !result.share_id) {
        setToast({ message: `Template "${id}" not found.`, variant: 'danger' })
        return
      }
      const template = apiTemplateToEntityTemplate(result)
      handleUseTemplate(template)
      setShowImportInput(false)
      setImportId('')
    } catch {
      setToast({ message: `Template "${id}" not found.`, variant: 'danger' })
    } finally {
      setImportLoading(false)
    }
  }

  async function handleUseTemplate(template: EntityTemplate) {
    setEditingTypeId(null)
    setSelectedTemplate(template)
    setEntityLabel(template.label)
    setEntityIcon(template.icon)
    setCustomFields([...template.customFields])
    setEditorLayout({ ...template.editorLayout })
    setListLayout({ ...template.listLayout })
    setVariantAxis(template.variantAxis ? { ...template.variantAxis } : null)
    setVersionableBaseFields([...(template.versionableBaseFields ?? [])])
    setVariantInheritance({ ...(template.variantInheritance ?? {}) })
    setShowTemplateSelector(false)
  }

  async function handleCreateFromScratch() {
    setEditingTypeId(null)
    setEntityLabel('')
    setEntityIcon('')
    setCustomFields([])
    setEditorLayout({ template: 'compact-card', imagePosition: 'top-right', imageSize: 'medium', headerFields: ['name'], sections: [] })
    setListLayout({ display: 'grid', cardSize: 'medium', showFields: ['name', 'description'] })
    setVariantAxis(null)
    setVersionableBaseFields([])
    setVariantInheritance({})
    setSelectedTemplate(null)
    setShowTemplateSelector(false)
  }

  function handleEditType(type: EntityTypeDefinition) {
    const normalized = normalizeTypeConfig(type)
    setEditingTypeId(normalized.id)
    setEntityLabel(normalized.label)
    setEntityIcon(normalized.icon)
    setCustomFields([...normalized.customFields])
    setEditorLayout({ ...normalized.editorLayout })
    setListLayout({ ...normalized.listLayout })
    setVariantAxis(normalized.variantAxis ?? null)
    setVersionableBaseFields([...(normalized.versionableBaseFields ?? [])])
    setVariantInheritance({ ...(normalized.variantInheritance ?? {}) })
    setSelectedTemplate(null)
    setShowTemplateSelector(false)
  }

  async function handleDeleteType(type: EntityTypeDefinition) {
    try {
      await sdk.entities.delete('entity_type_definitions', type.id)

      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('bobbinry:entities-changed', {
          detail: { collection: 'entity_type_definitions', action: 'deleted' }
        }))
      }

      setToast({ message: `Entity type "${type.label}" deleted.`, variant: 'success' })
      await loadEntityTypes()
    } catch (error) {
      console.error('[ConfigView] Failed to delete entity type:', error)
      setToast({ message: 'Failed to delete entity type.', variant: 'danger' })
    }
  }

  async function handleUpdateFromTemplate(type: EntityTypeDefinition) {
    const templateId = type.templateId
    if (!templateId) {
      setToast({ message: 'This entity type was not created from a template.', variant: 'danger' })
      return
    }

    // Find template from API templates or fall back to built-in
    const apiTemplate = apiTemplates.find(t => t.share_id === templateId || `template-${t.share_id?.replace('official-', '')}` === templateId)
    const template = apiTemplate
      ? apiTemplateToEntityTemplate(apiTemplate)
      : templates.find(t => t.id === templateId || t.shareId === templateId)

    if (!template) {
      setToast({ message: `Template "${templateId}" not found.`, variant: 'danger' })
      return
    }

    try {
      const existingByName = new Map(type.customFields.map(f => [f.name, f]))
      const mergedFields: FieldDefinition[] = []
      for (const templateField of template.customFields) {
        const existing = existingByName.get(templateField.name)
        if (existing) {
          existingByName.delete(templateField.name)
        }
        mergedFields.push({ ...templateField })
      }
      for (const [, customField] of existingByName) {
        mergedFields.push(customField)
      }

      const data = {
        type_id: getTypeId(type),
        label: type.label,
        icon: type.icon && type.icon !== DEFAULT_TYPE_ICON ? type.icon : template.icon,
        template_id: template.shareId || templateId,
        template_version: template.version || 1,
        base_fields: template.baseFields,
        // Merge the template's versionableBaseFields with any the user had set locally.
        // Users opting a base field in on their own shouldn't have that override removed
        // when they sync; the template's opt-ins are a superset.
        versionable_base_fields: Array.from(new Set([
          ...(type.versionableBaseFields ?? []),
          ...(template.versionableBaseFields ?? []),
        ])),
        // Prefer the user's existing axis (they may have renamed it or switched
        // ordered/unordered); fall back to the template default when they haven't
        // configured one yet.
        variant_axis: type.variantAxis ?? template.variantAxis ?? null,
        // The user's explicit choices win over the template's defaults — a
        // template sync shouldn't silently move a field's fallback.
        variant_inheritance: { ...(template.variantInheritance ?? {}), ...(type.variantInheritance ?? {}) },
        custom_fields: mergedFields,
        editor_layout: template.editorLayout,
        list_layout: template.listLayout,
        subtitle_fields: template.subtitleFields,
        allow_duplicates: true,
        schema_version: ((type as any).schema_version || 1) + 1,
      }

      await sdk.entities.update('entity_type_definitions', type.id, data)

      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('bobbinry:entities-changed', {
          detail: { collection: 'entity_type_definitions', action: 'updated' }
        }))
      }

      setToast({
        message: `"${type.label}" synced with template.`,
        variant: 'success'
      })
      await loadEntityTypes()
    } catch (error) {
      console.error('[ConfigView] Failed to update from template:', error)
      setToast({ message: 'Failed to update from template.', variant: 'danger' })
    }
  }

  async function handleDetachFromTemplate(type: EntityTypeDefinition) {
    if (!type.templateId) {
      setToast({ message: 'This entity type is not linked to a template.', variant: 'danger' })
      return
    }
    try {
      const result = await sdk.entities.detachTemplate(getTypeId(type))

      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('bobbinry:entities-changed', {
          detail: { collection: 'entity_type_definitions', action: 'updated' }
        }))
      }

      setToast({
        message: result.was_linked
          ? `"${type.label}" detached from template. Future upstream updates won't apply.`
          : `"${type.label}" was already standalone.`,
        variant: 'success',
      })
      await loadEntityTypes()
    } catch (error) {
      console.error('[ConfigView] Failed to detach from template:', error)
      setToast({ message: 'Failed to detach from template.', variant: 'danger' })
    }
  }

  async function handleSaveEntityType() {
    try {
      // When editing, preserve the original type_id (existing entities reference it)
      const editingType = editingTypeId ? entityTypes.find(t => t.id === editingTypeId) : null
      const typeIdValue = editingType ? getTypeId(editingType) : entityLabel.toLowerCase().replace(/[^a-z0-9]+/g, '_')

      // Prevent duplicate type_ids on creation (not editing)
      if (!editingType) {
        const existing = entityTypes.find(t => getTypeId(t) === typeIdValue)
        if (existing) {
          setToast({
            message: `An entity type "${existing.label}" already uses the identifier "${typeIdValue}". Edit the existing type or choose a different name.`,
            variant: 'danger'
          })
          return
        }
      }

      // Detect field changes for schema versioning
      let schemaVersion = 1
      let fieldHistory: Array<{ version: number; fields: FieldDefinition[]; changedAt: string }> = []
      let versionBumped = false

      if (editingType) {
        const originalFields: FieldDefinition[] = editingType.customFields || (editingType as any).custom_fields || []
        const currentVersion: number = (editingType as any).schema_version || 1
        fieldHistory = (editingType as any)._field_history || []
        schemaVersion = currentVersion

        const changes = detectFieldChanges(originalFields, customFields)
        if (changes.hasChanges) {
          // Bump version and archive old fields
          fieldHistory = [...fieldHistory, {
            version: currentVersion,
            fields: originalFields,
            changedAt: new Date().toISOString(),
          }]
          schemaVersion = currentVersion + 1
          versionBumped = true
        }
      }

      const data = {
        type_id: typeIdValue,
        label: entityLabel,
        icon: entityIcon,
        template_id: selectedTemplate?.shareId || selectedTemplate?.id || null,
        template_version: selectedTemplate?.version || null,
        base_fields: ['name', 'description', 'tags', 'image_url'],
        versionable_base_fields: versionableBaseFields,
        custom_fields: customFields,
        editor_layout: editorLayout,
        list_layout: listLayout,
        subtitle_fields: selectedTemplate?.subtitleFields || [],
        allow_duplicates: true,
        variant_axis: variantAxis,
        variant_inheritance: denseInheritance(variantInheritance, versionableBaseFields, customFields, variantAxis),
        schema_version: schemaVersion,
        _field_history: fieldHistory,
      }

      if (editingTypeId) {
        await sdk.entities.update('entity_type_definitions', editingTypeId, data)
      } else {
        await sdk.entities.create('entity_type_definitions', data)
      }

      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('bobbinry:entities-changed', {
          detail: { collection: 'entity_type_definitions', action: editingTypeId ? 'updated' : 'created' }
        }))
      }

      setToast({
        message: editingTypeId
          ? versionBumped
            ? `Entity type "${entityLabel}" updated (schema v${schemaVersion}). Existing entities will show an update prompt.`
            : `Entity type "${entityLabel}" updated.`
          : `Entity type "${entityLabel}" created! It's now available in the navigation panel.`,
        variant: 'success'
      })

      await loadEntityTypes()

      if (!editingTypeId) {
        // New type created — navigate to the "add new entity" form
        navigateToNewEntity(typeIdValue, { label: entityLabel, icon: entityIcon } as EntityTypeDefinition)
      }

      setShowTemplateSelector(true)
      setSelectedTemplate(null)
      setEditingTypeId(null)
    } catch (error) {
      console.error('[ConfigView] Failed to save entity type:', error)
      setToast({ message: 'Failed to save entity type. Check console for details.', variant: 'danger' })
    }
  }

  if (showTemplateSelector) {
    return (
      <>
        <style>{`
          .scrollable-config::-webkit-scrollbar {
            width: 8px;
          }
          .scrollable-config::-webkit-scrollbar-track {
            background: rgb(243 244 246);
          }
          .dark .scrollable-config::-webkit-scrollbar-track {
            background: rgb(31 41 55);
          }
          .scrollable-config::-webkit-scrollbar-thumb {
            background: rgb(209 213 219);
            border-radius: 9999px;
          }
          .dark .scrollable-config::-webkit-scrollbar-thumb {
            background: rgb(75 85 99);
          }
          .scrollable-config::-webkit-scrollbar-thumb:hover {
            background: rgb(156 163 175);
          }
          .dark .scrollable-config::-webkit-scrollbar-thumb:hover {
            background: rgb(107 114 128);
          }
        `}</style>
        <div className="h-full overflow-y-auto p-4 sm:p-8 scrollable-config">
        <div className="mb-8">
          <h1 className="font-display text-2xl sm:text-3xl font-semibold mb-2 text-gray-900 dark:text-gray-100">
            Entity types
          </h1>
          <p className="text-gray-600 dark:text-gray-400">
            Create custom entity types for your worldbuilding
          </p>
        </div>

        {/* Existing Entity Types */}
        {entityTypes.length > 0 && (
          <div className="mb-8">
            <h2 className="text-xl font-semibold mb-4 text-gray-900 dark:text-gray-100">
              Your entity types ({entityTypes.length})
            </h2>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-4">
              {entityTypes.map(type => (
                <EntityTypeCard
                  key={type.id}
                  type={type}
                  onEdit={handleEditType}
                  onDelete={handleDeleteType}
                  onViewAll={navigateToEntityList}
                  onNewEntity={navigateToNewEntity}
                  onUpdateFromTemplate={handleUpdateFromTemplate}
                  onDetachFromTemplate={handleDetachFromTemplate}
                  onPublish={handlePublishAsTemplate}
                  needsSync={typeNeedsTemplateSync(type, apiTemplates)}
                />
              ))}
            </div>
          </div>
        )}

        {/* Create New */}
        <div className="mb-6">
          <h2 className="text-xl font-semibold mb-4 text-gray-900 dark:text-gray-100">
            Create a new entity type
          </h2>
          <div className="flex gap-4 mb-6 flex-wrap">
            <button
              onClick={handleCreateFromScratch}
              className="px-6 py-3 border-2 border-gray-300 dark:border-gray-600 text-gray-900 dark:text-gray-100 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-800 cursor-pointer"
            >
              Create from scratch
            </button>
            {showImportInput ? (
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={importId}
                  onChange={(e) => setImportId(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleImportById()}
                  placeholder="Enter template ID..."
                  autoFocus
                  className="px-4 py-2.5 border-2 border-blue-400 dark:border-blue-600 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 w-52"
                />
                <button
                  onClick={handleImportById}
                  disabled={!importId.trim() || importLoading}
                  className="px-4 py-2.5 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
                >
                  {importLoading ? '...' : 'Import'}
                </button>
                <button
                  onClick={() => { setShowImportInput(false); setImportId('') }}
                  className="px-3 py-2.5 text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                onClick={() => setShowImportInput(true)}
                className="px-6 py-3 border-2 border-gray-300 dark:border-gray-600 text-gray-900 dark:text-gray-100 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-800 cursor-pointer"
              >
                Import by ID
              </button>
            )}
          </div>
        </div>

        {/* Official Templates */}
        <div>
          <h3 className="text-lg font-medium mb-1 text-gray-900 dark:text-gray-100">
            Start from a template
          </h3>
          <p className="mb-4 text-sm text-gray-500 dark:text-gray-400">
            Starting points for a new type — these aren&apos;t your types, so their
            icons and fields are only what you&apos;d get if you used one.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-6">
            {(apiTemplates.filter(t => t.official).length > 0
              ? apiTemplates.filter(t => t.official).map(t => apiTemplateToEntityTemplate(t))
              : templates
            ).map((template: EntityTemplate) => (
              <div
                key={template.shareId || template.id}
                className="p-6 border-2 border-gray-200 dark:border-gray-700 rounded-lg hover:border-blue-400 dark:hover:border-blue-600 bg-white dark:bg-gray-800"
              >
                <div className="flex items-start gap-4 mb-3">
                  <span className="text-4xl opacity-80">{template.icon}</span>
                  <div className="flex-1">
                    <span className="mb-1 inline-block rounded bg-gray-200 px-1.5 py-0.5 text-[11px] font-medium text-gray-600 dark:bg-gray-700 dark:text-gray-300">
                      Template
                    </span>
                    <h4 className="text-xl font-semibold text-gray-900 dark:text-gray-100">
                      {template.label}
                    </h4>
                    <p className="text-sm text-gray-600 dark:text-gray-400">
                      {template.description}
                    </p>
                  </div>
                </div>

                <div className="text-sm text-gray-600 dark:text-gray-400 mb-3">
                  <strong>Includes:</strong> {template.customFields.slice(0, 4).map(f => f.label).join(', ')}
                  {template.customFields.length > 4 && `, +${template.customFields.length - 4} more`}
                </div>

                <div className="flex gap-2">
                  <button
                    onClick={() => handleUseTemplate(template)}
                    className="flex-1 px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700 cursor-pointer"
                  >
                    Use template
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation()
                      setPreviewTemplate(template)
                    }}
                    className="px-4 py-2 border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 rounded hover:bg-gray-50 dark:hover:bg-gray-700 cursor-pointer"
                  >
                    Preview
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Preview Modal */}
        {previewTemplate && (
          <TemplatePreviewModal
            template={previewTemplate}
            onClose={() => setPreviewTemplate(null)}
            onUseTemplate={(template) => {
              setPreviewTemplate(null)
              handleUseTemplate(template)
            }}
          />
        )}
      </div>
      {toast && (
        <ToastContainer position="bottom-center">
          <Toast message={toast.message} variant={toast.variant} duration={4000} onDismiss={dismissToast} />
        </ToastContainer>
      )}
      </>
    )
  }

  // Customization view
  return (
    <>
      <style>{`
        .scrollable-config::-webkit-scrollbar {
          width: 8px;
        }
        .scrollable-config::-webkit-scrollbar-track {
          background: rgb(243 244 246);
        }
        .dark .scrollable-config::-webkit-scrollbar-track {
          background: rgb(31 41 55);
        }
        .scrollable-config::-webkit-scrollbar-thumb {
          background: rgb(209 213 219);
          border-radius: 9999px;
        }
        .dark .scrollable-config::-webkit-scrollbar-thumb {
          background: rgb(75 85 99);
        }
        .scrollable-config::-webkit-scrollbar-thumb:hover {
          background: rgb(156 163 175);
        }
        .dark .scrollable-config::-webkit-scrollbar-thumb:hover {
          background: rgb(107 114 128);
        }
      `}</style>
      <div className="h-full overflow-y-auto p-4 sm:p-8 scrollable-config">
      <button
        onClick={() => {
          setShowTemplateSelector(true)
          setSelectedTemplate(null)
          setEditingTypeId(null)
        }}
        className="mb-6 min-h-10 lg:min-h-0 rounded text-blue-700 dark:text-blue-400 hover:underline flex items-center gap-1"
      >
        <ChevronLeftIcon /> Back
      </button>

      {/* Header */}
      <div className="mb-8">
        <h2 className="text-3xl font-bold mb-6 text-gray-900 dark:text-gray-100">
          {editingTypeId ? `Edit "${entityLabel}"` : 'New entity type'}
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-6 mb-6">
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
              Entity type name
            </label>
            <input
              type="text"
              value={entityLabel}
              onChange={(e) => setEntityLabel(e.target.value)}
              placeholder="e.g., Characters, Locations, Spells"
              className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
              Icon (emoji)
            </label>
            <input
              type="text"
              value={entityIcon}
              onChange={(e) => setEntityIcon(e.target.value)}
              placeholder="🧙"
              className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 text-2xl"
            />
          </div>
        </div>

        <div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-lg p-4 mb-6">
          <div className="text-sm text-blue-800 dark:text-blue-200">
            <strong>Base fields (automatically included):</strong> name, description, tags, image_url
          </div>
        </div>
      </div>

      {/* Field Builder */}
      <FieldBuilder
        fields={customFields}
        onChange={setCustomFields}
        entityTypes={entityTypes.map(et => ({
          typeId: getTypeId(et),
          label: et.label,
          icon: et.icon,
        }))}
      />

      {/* Layout Designer */}
      <div className="mt-8 pt-8 border-t border-gray-200 dark:border-gray-700">
        <LayoutDesigner
          fields={customFields}
          editorLayout={editorLayout}
          listLayout={listLayout}
          onChange={(newEditorLayout, newListLayout) => {
            setEditorLayout(newEditorLayout)
            setListLayout(newListLayout)
          }}
        />
      </div>

      {/* Variant axis (optional) */}
      <div className="mt-8 pt-8 border-t border-gray-200 dark:border-gray-700">
        <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100 mb-2">
          Variants {' '}
          <span className="text-sm font-normal text-gray-500 dark:text-gray-400">(optional)</span>
        </h3>
        <p className="text-sm text-gray-600 dark:text-gray-400 mb-4">
          Enable variants if entities of this type should have multiple named states
          — e.g. a character at different levels, or a shifter&rsquo;s Cat and Wolf forms.
          Only fields marked <strong>Versionable</strong> above can differ between variants.
        </p>
        <label className="flex items-center gap-2 cursor-pointer mb-3">
          <input
            type="checkbox"
            checked={variantAxis !== null}
            onChange={(e) => {
              if (e.target.checked) {
                setVariantAxis({ id: 'variant', label: 'Variant', kind: 'unordered' })
              } else {
                setVariantAxis(null)
              }
            }}
            className="w-4 h-4"
          />
          <span className="text-sm text-gray-700 dark:text-gray-300">
            Enable variants
          </span>
        </label>
        {variantAxis && (
          <div className="space-y-4 pl-6">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Axis label
                </label>
                <input
                  type="text"
                  value={variantAxis.label}
                  onChange={(e) => setVariantAxis({ ...variantAxis, label: e.target.value })}
                  placeholder="e.g. Book, Level, Form"
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Axis id (internal)
                </label>
                <input
                  type="text"
                  value={variantAxis.id}
                  onChange={(e) => setVariantAxis({
                    ...variantAxis,
                    id: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_'),
                  })}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 font-mono text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Ordering
                </label>
                <select
                  value={variantAxis.kind}
                  onChange={(e) => setVariantAxis({
                    ...variantAxis,
                    kind: e.target.value as 'ordered' | 'unordered',
                  })}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100"
                >
                  <option value="unordered">Unordered (forms: Cat, Wolf)</option>
                  <option value="ordered">Ordered (progression: Book 1 to 5)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Presets
              </label>
              <input
                type="text"
                value={presetsDraft ?? (variantAxis.presets ?? []).join(', ')}
                onChange={(e) => setPresetsDraft(e.target.value)}
                onBlur={() => {
                  if (presetsDraft === null) return
                  const presets = presetsDraft.split(',').map(s => s.trim()).filter(Boolean)
                  const { presets: _dropped, ...rest } = variantAxis
                  setVariantAxis(presets.length > 0 ? { ...rest, presets } : rest)
                  setPresetsDraft(null)
                }}
                placeholder="e.g. Book 1, Book 2, Book 3"
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100"
              />
              <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                Comma-separated, in order. Each entity can add the ones it&apos;s missing in one click.
              </p>
            </div>

            <div>
              <div className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Versionable base fields
              </div>
              <p className="text-xs text-gray-500 dark:text-gray-400 mb-2">
                Base fields are shared across variants by default.
                Check a field to let each variant override it.
              </p>
              <div className="flex flex-wrap gap-4">
                {['name', 'description', 'image_url', 'tags'].map(field => (
                  <label key={field} className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={versionableBaseFields.includes(field)}
                      onChange={(e) => {
                        if (e.target.checked) {
                          setVersionableBaseFields([...versionableBaseFields, field])
                        } else {
                          setVersionableBaseFields(versionableBaseFields.filter(f => f !== field))
                        }
                      }}
                      className="w-4 h-4"
                    />
                    <span className="text-sm text-gray-700 dark:text-gray-300 font-mono">
                      {field}
                    </span>
                  </label>
                ))}
              </div>
            </div>

            {/* Per-field fallback — only meaningful when "later" is defined. */}
            {variantAxis.kind === 'ordered' && (
              <div>
                <div className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  When a {variantAxis.label.toLowerCase()}{' '}doesn&apos;t set a field
                </div>
                <p className="text-xs text-gray-500 dark:text-gray-400 mb-3">
                  Fall back to the shared base value, or carry the previous{' '}
                  {variantAxis.label.toLowerCase()}&apos;s value forward. Illustrations carry
                  forward by default — a portrait set at one point stays current until a
                  new one supersedes it.
                </p>
                {inheritableFieldNames(versionableBaseFields, customFields).length === 0 ? (
                  <p className="text-xs text-gray-500 dark:text-gray-400 italic">
                    No versionable fields yet — check one above, or mark a custom field
                    versionable.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {inheritableFieldNames(versionableBaseFields, customFields).map(field => {
                      const mode = inheritModeFor(
                        { versionableBaseFields, customFields, variantAxis, variantInheritance },
                        field
                      )
                      return (
                        <div key={field} className="flex flex-wrap items-center gap-3">
                          <span className="w-40 shrink-0 truncate font-mono text-sm text-gray-700 dark:text-gray-300">
                            {field === GALLERY_INHERIT_KEY ? 'images (gallery)' : field}
                          </span>
                          <div className="flex rounded-md border border-gray-300 dark:border-gray-600 overflow-hidden">
                            {(['base', 'forward'] as const).map(option => (
                              <button
                                key={option}
                                type="button"
                                aria-pressed={mode === option}
                                onClick={() => setVariantInheritance({ ...variantInheritance, [field]: option })}
                                className={`px-3 py-1 text-xs font-medium cursor-pointer transition-colors ${
                                  mode === option
                                    ? 'bg-blue-600 text-white'
                                    : 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-700'
                                }`}
                              >
                                {option === 'base' ? 'Base' : `Previous ${variantAxis.label.toLowerCase()}`}
                              </button>
                            ))}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Save Actions */}
      <div className="mt-8 pt-6 border-t border-gray-200 dark:border-gray-700 flex justify-end gap-3">
        <button
          onClick={() => {
            setShowTemplateSelector(true)
            setSelectedTemplate(null)
            setEditingTypeId(null)
          }}
          className="px-6 py-2 border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700"
        >
          Cancel
        </button>
        <button
          onClick={async () => {
            await handleSaveEntityType()
          }}
          disabled={!entityLabel || !entityIcon}
          className="px-6 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {editingTypeId ? 'Save Changes' : 'Save Entity Type'}
        </button>
      </div>
    </div>
    {toast && (
      <ToastContainer position="bottom-center">
        <Toast message={toast.message} variant={toast.variant} duration={4000} onDismiss={dismissToast} />
      </ToastContainer>
    )}
    </>
  )
}

/** Entity type card with edit/delete actions */
function EntityTypeCard({
  type,
  onEdit,
  onDelete,
  onViewAll,
  onNewEntity,
  onUpdateFromTemplate,
  onDetachFromTemplate,
  onPublish,
  needsSync,
}: {
  type: EntityTypeDefinition
  onEdit: (type: EntityTypeDefinition) => void
  onDelete: (type: EntityTypeDefinition) => void
  onViewAll: (typeId: string, type: EntityTypeDefinition) => void
  onNewEntity: (typeId: string, type: EntityTypeDefinition) => void
  onUpdateFromTemplate: (type: EntityTypeDefinition) => void
  onDetachFromTemplate: (type: EntityTypeDefinition) => void
  onPublish: (type: EntityTypeDefinition) => void
  needsSync: boolean
}) {
  const typeId = getTypeId(type)
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [confirmDetach, setConfirmDetach] = useState(false)
  const fieldCount = (type.baseFields?.length || 4) + (type.customFields?.length || 0)
  const isTemplateLinked = Boolean(type.templateId)

  const closeMenu = () => { setMenu(null); setConfirmDelete(false); setConfirmDetach(false) }

  return (
    <div className="group relative min-w-0 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 transition-colors hover:border-gray-300 dark:hover:border-gray-600">
      <div className="absolute top-1 right-1 z-10">
        <button
          type="button"
          onClick={(e) => {
            if (menu) return closeMenu()
            const box = e.currentTarget.getBoundingClientRect()
            setMenu({ x: box.right - 200, y: box.bottom + 2 })
          }}
          aria-haspopup="menu"
          aria-expanded={menu !== null}
          aria-label={`Actions for ${type.label}`}
          className="flex h-10 w-10 lg:h-8 lg:w-8 items-center justify-center rounded-md text-gray-500 dark:text-gray-400 lg:opacity-0 group-hover:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100 pointer-coarse:opacity-100 hover:text-gray-800 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          title="Type actions"
        >
          <MoreIcon />
        </button>
        {menu && (
          <Menu at={menu} label={`Actions for ${type.label}`} onClose={closeMenu}>
            <MenuItem onSelect={() => onEdit(type)}>Edit fields</MenuItem>
            {needsSync && <MenuItem onSelect={() => onUpdateFromTemplate(type)}>Sync template</MenuItem>}
            {isTemplateLinked && (
              !confirmDetach ? (
                <MenuItem
                  keepOpen
                  onSelect={() => setConfirmDetach(true)}
                  title="Stop receiving future upstream updates from this template"
                >
                  Detach template
                </MenuItem>
              ) : (
                <>
                  <div className="px-3 py-2 text-xs text-gray-600 dark:text-gray-300">
                    Future upstream updates won&apos;t apply. Your fields and entities stay.
                  </div>
                  <MenuItem onSelect={() => onDetachFromTemplate(type)}>Confirm detach</MenuItem>
                </>
              )
            )}
            <MenuItem onSelect={() => onPublish(type)}>Share template</MenuItem>
            <MenuSeparator />
            {!confirmDelete ? (
              <MenuItem keepOpen tone="danger" onSelect={() => setConfirmDelete(true)}>Delete</MenuItem>
            ) : (
              <MenuItem tone="danger" onSelect={() => onDelete(type)}>Confirm delete</MenuItem>
            )}
          </Menu>
        )}
      </div>

      {/* Card body — clickable to view all */}
      <button
        onClick={() => onViewAll(typeId, type)}
        className="w-full text-left p-3 pr-10 sm:p-5 sm:pr-10 pb-3 rounded-xl cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
      >
        <div className="flex items-center gap-3 mb-2">
          <span aria-hidden className="text-2xl sm:text-3xl w-8 h-8 sm:w-10 sm:h-10 shrink-0 flex items-center justify-center rounded-lg bg-gray-50 dark:bg-gray-700/50">{type.icon}</span>
          <div className="min-w-0">
            <div className="font-semibold text-gray-900 dark:text-gray-100 break-words">{type.label}</div>
            <div className="text-xs text-gray-500 dark:text-gray-400">{fieldCount} fields</div>
          </div>
        </div>
      </button>

      {/* Quick action */}
      <div className="px-3 sm:px-5 pb-4">
        <button
          onClick={() => onNewEntity(typeId, type)}
          className="w-full min-h-10 lg:min-h-0 px-3 py-1.5 text-xs font-medium text-blue-700 dark:text-blue-400 border border-blue-200 dark:border-blue-800 rounded-md hover:bg-blue-50 dark:hover:bg-blue-900/20 transition-colors cursor-pointer"
        >
          {newEntryLabel(type.label)}
        </button>
      </div>
    </div>
  )
}
