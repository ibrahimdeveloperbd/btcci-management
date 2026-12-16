import { ResourceManager, publishAtField, statusCol, statusField } from '../../../components/crud/ResourceManager';
import { fmtDate } from '../../../lib/format';
import { PageHeader } from '../../../components/ui';

export default function MediaCms() {
  return (
    <>
      <PageHeader title="Gallery & Publications" />
      <div className="space-y-6">
        <ResourceManager config={{
          table: 'gallery_albums', title: 'Gallery albums', order: { column: 'event_date' },
          fields: [{ name: 'title_en', label: 'Title (English)', required: true }, { name: 'title_bn', label: 'Title (Bangla)' }, { name: 'event_date', label: 'Date', type: 'date' },
            { name: 'cover_image', label: 'Cover image', type: 'image' }, { name: 'description', label: 'Description', type: 'textarea' }, statusField, publishAtField],
          columns: [{ key: 'c', label: '', render: (r) => r.cover_image && <img src={r.cover_image} alt="" className="h-10 w-14 rounded object-cover" /> }, { key: 'title_en', label: 'Album' }, { key: 'event_date', label: 'Date', render: (r) => fmtDate(r.event_date) }, statusCol],
        }} />
        <ResourceManager config={{
          table: 'gallery_items', title: 'Photos & videos', sortable: true, select: '*, gallery_albums(title_en)',
          fields: [{ name: 'album_id', label: 'Album', type: 'relation', required: true, relation: { table: 'gallery_albums', label: 'title_en' } },
            { name: 'media_type', label: 'Type', type: 'select', required: true, default: 'photo', options: [{ value: 'photo', label: 'Photo' }, { value: 'video', label: 'Video (YouTube URL or MP4)' }] },
            { name: 'url', label: 'Image / video', type: 'image', required: true, full: true }, { name: 'caption_en', label: 'Caption (English)' }, { name: 'caption_bn', label: 'Caption (Bangla)' }, { name: 'sort_order', label: 'Order', type: 'number', default: 0 }],
          columns: [{ key: 't', label: '', render: (r) => r.media_type === 'photo' ? <img src={r.url} alt="" className="h-10 w-14 rounded object-cover" /> : '▶' }, { key: 'a', label: 'Album', render: (r) => r.gallery_albums?.title_en }, { key: 'caption_en', label: 'Caption' }],
        }} />
        <ResourceManager config={{
          table: 'publications', title: 'Publications', searchFields: ['title_en'], order: { column: 'published_on' },
          fields: [{ name: 'category', label: 'Category', type: 'select', required: true, options: ['annual_report', 'newsletter', 'research', 'press_release', 'directory', 'other'].map((v) => ({ value: v, label: v.replace('_', ' ') })) },
            { name: 'published_on', label: 'Publication date', type: 'date' }, { name: 'title_en', label: 'Title (English)', required: true }, { name: 'title_bn', label: 'Title (Bangla)' },
            { name: 'file_url', label: 'File (PDF)', type: 'file', required: true, full: true }, { name: 'cover_image', label: 'Cover image', type: 'image', full: true }, { name: 'description', label: 'Description', type: 'textarea' }, statusField, publishAtField],
          columns: [{ key: 'category', label: 'Category' }, { key: 'title_en', label: 'Title' }, { key: 'published_on', label: 'Date', render: (r) => fmtDate(r.published_on) }, statusCol],
        }} />
      </div>
    </>
  );
}
