import { ResourceManager, publishAtField, statusCol, statusField } from '../../../components/crud/ResourceManager';
import { fmtDateTime } from '../../../lib/format';
import { Button, PageHeader } from '../../../components/ui';

export default function PagesCms() {
  return (
    <>
      <PageHeader title="Pages" subtitle="About, Membership and any custom page (shown at /page/slug). Body accepts basic HTML." />
      <ResourceManager config={{
        table: 'cms_pages', title: 'Pages', searchFields: ['title_en', 'slug'], order: { column: 'updated_at' },
        fields: [
          { name: 'title_en', label: 'Title (English)', required: true }, { name: 'title_bn', label: 'Title (Bangla)' },
          { name: 'slug', label: 'URL slug', type: 'slug', from: 'title_en', required: true, hint: '"about" and "membership" are linked from the main menu' },
          { name: 'hero_image', label: 'Header image', type: 'image' },
          { name: 'body_en', label: 'Content (English, HTML)', type: 'html' }, { name: 'body_bn', label: 'Content (Bangla, HTML)', type: 'html' },
          { name: 'seo_description', label: 'SEO description', full: true }, statusField, publishAtField,
        ],
        columns: [{ key: 'title_en', label: 'Title' }, { key: 'slug', label: 'Slug' }, statusCol, { key: 'updated_at', label: 'Updated', render: (r) => fmtDateTime(r.updated_at) },
          { key: 'v', label: '', render: (r) => <Button size="sm" variant="ghost" onClick={(e) => { e.stopPropagation(); window.open(['about', 'membership'].includes(r.slug) ? `/${r.slug}` : `/page/${r.slug}`, '_blank'); }}>Preview</Button> }],
      }} />
    </>
  );
}
