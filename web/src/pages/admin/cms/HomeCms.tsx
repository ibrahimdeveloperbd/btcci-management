import { ResourceManager, publishAtField, statusCol, statusField } from '../../../components/crud/ResourceManager';
import { Badge, PageHeader } from '../../../components/ui';

export default function HomeCms() {
  return (
    <>
      <PageHeader title="Homepage & Navigation" subtitle="Hero slider, homepage sections and menus. Use the arrows to reorder." />
      <div className="space-y-6">
        <ResourceManager config={{
          table: 'cms_sliders', title: 'Hero slider', sortable: true,
          fields: [
            { name: 'title_en', label: 'Title (English)', required: true, full: true }, { name: 'title_bn', label: 'Title (Bangla)', full: true },
            { name: 'subtitle_en', label: 'Subtitle (English)', type: 'textarea' }, { name: 'subtitle_bn', label: 'Subtitle (Bangla)', type: 'textarea' },
            { name: 'image_url', label: 'Background image', type: 'image', required: true, full: true },
            { name: 'cta_label_en', label: 'Button label (EN)' }, { name: 'cta_label_bn', label: 'Button label (BN)' }, { name: 'cta_url', label: 'Button link', hint: 'e.g. /apply' },
            { name: 'sort_order', label: 'Order', type: 'number', default: 0 }, statusField, publishAtField,
          ],
          columns: [{ key: 'img', label: '', render: (r) => r.image_url && <img src={r.image_url} alt="" className="h-10 w-16 rounded object-cover" /> }, { key: 'title_en', label: 'Title' }, statusCol],
        }} />
        <ResourceManager config={{
          table: 'cms_sections', title: 'Homepage sections', sortable: true, canDelete: false,
          subtitle: 'Items (JSON) — list of {"title_en","title_bn","text_en","text_bn","icon"}. Icons: TrendingUp, Briefcase, Users, Landmark, Globe, Handshake, Plane, Factory, Award, Star.',
          fields: [
            { name: 'section_key', label: 'Key', required: true, hint: 'about, focus_areas, benefits, membership_cta' }, { name: 'is_visible', label: 'Visible', type: 'boolean', default: true },
            { name: 'title_en', label: 'Title (English)', required: true }, { name: 'title_bn', label: 'Title (Bangla)' },
            { name: 'body_en', label: 'Text (English)', type: 'textarea' }, { name: 'body_bn', label: 'Text (Bangla)', type: 'textarea' },
            { name: 'items', label: 'Items (JSON)', type: 'json' }, { name: 'image_url', label: 'Image', type: 'image' }, { name: 'sort_order', label: 'Order', type: 'number', default: 0 },
          ],
          columns: [{ key: 'section_key', label: 'Key' }, { key: 'title_en', label: 'Title' }, { key: 'is_visible', label: 'Visible', render: (r) => <Badge status={r.is_visible ? 'published' : 'draft'}>{r.is_visible ? 'Visible' : 'Hidden'}</Badge> }],
        }} />
        <ResourceManager config={{
          table: 'cms_menu_items', title: 'Menus', sortable: true,
          filters: [{ name: 'menu', label: 'Menu', options: [{ value: 'main', label: 'Main' }, { value: 'footer', label: 'Footer' }, { value: 'quick', label: 'Quick links' }] }],
          fields: [
            { name: 'menu', label: 'Menu', type: 'select', required: true, default: 'main', options: [{ value: 'main', label: 'Main' }, { value: 'footer', label: 'Footer' }, { value: 'quick', label: 'Quick links' }] },
            { name: 'label_en', label: 'Label (English)', required: true }, { name: 'label_bn', label: 'Label (Bangla)' }, { name: 'url', label: 'Link', required: true, hint: '/about, /page/my-slug or https://…' },
            { name: 'parent_id', label: 'Parent item', type: 'relation', relation: { table: 'cms_menu_items', label: 'label_en' } },
            { name: 'sort_order', label: 'Order', type: 'number', default: 0 }, { name: 'is_active', label: 'Active', type: 'boolean', default: true }, { name: 'open_new_tab', label: 'Open in new tab', type: 'boolean' },
          ],
          columns: [{ key: 'menu', label: 'Menu' }, { key: 'label_en', label: 'Label' }, { key: 'url', label: 'Link' }, { key: 'is_active', label: 'Active', render: (r) => <Badge status={r.is_active ? 'active' : 'inactive'} /> }],
        }} />
      </div>
    </>
  );
}
