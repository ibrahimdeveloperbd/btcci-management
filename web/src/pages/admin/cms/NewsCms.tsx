import { ResourceManager, publishAtField, statusCol, statusField } from '../../../components/crud/ResourceManager';
import { fmtDateTime } from '../../../lib/format';
import { PageHeader } from '../../../components/ui';

export default function NewsCms() {
  return (
    <>
      <PageHeader title="News & Notices" />
      <ResourceManager config={{
        table: 'cms_posts', title: 'Posts', searchFields: ['title_en', 'slug'], order: { column: 'created_at' },
        filters: [{ name: 'post_type', label: 'Type', options: [{ value: 'news', label: 'News' }, { value: 'notice', label: 'Notice' }, { value: 'press_release', label: 'Press release' }] },
          { name: 'status', label: 'Status', options: ['draft', 'published', 'scheduled', 'archived'].map((v) => ({ value: v, label: v })) }],
        fields: [
          { name: 'post_type', label: 'Type', type: 'select', required: true, default: 'news', options: [{ value: 'news', label: 'News' }, { value: 'notice', label: 'Notice' }, { value: 'press_release', label: 'Press release' }] },
          { name: 'is_featured', label: 'Featured', type: 'boolean' },
          { name: 'title_en', label: 'Title (English)', required: true }, { name: 'title_bn', label: 'Title (Bangla)' },
          { name: 'slug', label: 'URL slug', type: 'slug', from: 'title_en', required: true },
          { name: 'cover_image', label: 'Cover image', type: 'image' },
          { name: 'excerpt_en', label: 'Summary (English)', type: 'textarea' }, { name: 'excerpt_bn', label: 'Summary (Bangla)', type: 'textarea' },
          { name: 'body_en', label: 'Content (English, HTML)', type: 'html' }, { name: 'body_bn', label: 'Content (Bangla, HTML)', type: 'html' },
          { name: 'attachment_url', label: 'Attachment (PDF)', type: 'file' }, statusField, publishAtField,
        ],
        columns: [{ key: 'post_type', label: 'Type' }, { key: 'title_en', label: 'Title' }, statusCol, { key: 'publish_at', label: 'Publish at', render: (r) => fmtDateTime(r.publish_at ?? r.created_at) }],
      }} />
    </>
  );
}
