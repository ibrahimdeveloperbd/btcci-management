// Structured translation resources. Official names/content are not machine-translated:
// content tables carry *_en / *_bn fields edited by BTCCI staff in the CMS.
export const en = {
  'nav.home': 'Home', 'nav.memberLogin': 'Member Login', 'nav.apply': 'Apply for Membership', 'nav.track': 'Track Application',
  'nav.staff': 'Staff Login', 'nav.portal': 'Member Portal', 'nav.admin': 'Admin Workspace', 'nav.logout': 'Sign out',
  'common.search': 'Search', 'common.save': 'Save', 'common.cancel': 'Cancel', 'common.submit': 'Submit', 'common.edit': 'Edit',
  'common.delete': 'Delete', 'common.view': 'View', 'common.loading': 'Loading…', 'common.noData': 'Nothing here yet',
  'common.readMore': 'Read more', 'common.viewAll': 'View all', 'common.download': 'Download', 'common.back': 'Back',
  'common.export': 'Export', 'common.status': 'Status', 'common.actions': 'Actions', 'common.all': 'All',
  'home.heroFallback': 'Building bridges between Bangladesh and Thailand',
  'home.heroSub': 'Promoting trade, investment and partnership between the business communities of Bangladesh and Thailand.',
  'home.latestNews': 'News & Notices', 'home.upcomingEvents': 'Upcoming Events', 'home.gallery': 'Gallery', 'home.leadership': 'Leadership',
  'home.joinCta': 'Become a member', 'home.boardCta': 'Meet the Board',
  'directory.title': 'Member Directory', 'directory.search': 'Search by company, name or membership number',
  'apply.title': 'Membership Application', 'apply.success': 'Your application has been submitted.',
  'track.title': 'Track Your Application', 'login.title': 'Member Login', 'login.staffTitle': 'Staff Sign-in',
  'login.email': 'E-mail', 'login.password': 'Password', 'login.signIn': 'Sign in', 'login.forgot': 'Forgot password?',
  'portal.dashboard': 'Dashboard', 'portal.profile': 'Personal Profile', 'portal.company': 'Company Profile',
  'portal.membership': 'Membership', 'portal.invoices': 'Invoices', 'portal.payments': 'Payment History', 'portal.renewal': 'Renewal',
  'portal.documents': 'Documents', 'portal.notifications': 'Notifications', 'portal.events': 'Events',
  'footer.rights': 'All rights reserved.', 'contact.title': 'Contact Us',
} as const;

export type DictKey = keyof typeof en;

export const bn: Partial<Record<DictKey, string>> = {
  'nav.home': 'হোম', 'nav.memberLogin': 'সদস্য লগইন', 'nav.apply': 'সদস্যপদের আবেদন', 'nav.track': 'আবেদন ট্র্যাক করুন',
  'nav.staff': 'স্টাফ লগইন', 'nav.portal': 'সদস্য পোর্টাল', 'nav.admin': 'অ্যাডমিন', 'nav.logout': 'সাইন আউট',
  'common.search': 'অনুসন্ধান', 'common.save': 'সংরক্ষণ', 'common.cancel': 'বাতিল', 'common.submit': 'জমা দিন', 'common.edit': 'সম্পাদনা',
  'common.delete': 'মুছুন', 'common.view': 'দেখুন', 'common.loading': 'লোড হচ্ছে…', 'common.noData': 'এখনও কিছু নেই',
  'common.readMore': 'আরও পড়ুন', 'common.viewAll': 'সব দেখুন', 'common.download': 'ডাউনলোড', 'common.back': 'ফিরে যান',
  'common.export': 'এক্সপোর্ট', 'common.status': 'অবস্থা', 'common.actions': 'কার্যক্রম', 'common.all': 'সব',
  'home.heroFallback': 'বাংলাদেশ ও থাইল্যান্ডের মধ্যে সেতুবন্ধন',
  'home.heroSub': 'বাংলাদেশ ও থাইল্যান্ডের ব্যবসায়ী সম্প্রদায়ের মধ্যে বাণিজ্য, বিনিয়োগ ও অংশীদারিত্ব প্রসার।',
  'home.latestNews': 'সংবাদ ও নোটিশ', 'home.upcomingEvents': 'আসন্ন ইভেন্ট', 'home.gallery': 'গ্যালারি', 'home.leadership': 'নেতৃত্ব',
  'home.joinCta': 'সদস্য হোন', 'home.boardCta': 'পরিচালনা পর্ষদ',
  'directory.title': 'সদস্য তালিকা', 'directory.search': 'কোম্পানি, নাম বা সদস্য নম্বর দিয়ে খুঁজুন',
  'apply.title': 'সদস্যপদের আবেদন', 'apply.success': 'আপনার আবেদন জমা হয়েছে।',
  'track.title': 'আবেদনের অবস্থা', 'login.title': 'সদস্য লগইন', 'login.staffTitle': 'স্টাফ সাইন-ইন',
  'login.email': 'ই-মেইল', 'login.password': 'পাসওয়ার্ড', 'login.signIn': 'সাইন ইন', 'login.forgot': 'পাসওয়ার্ড ভুলে গেছেন?',
  'portal.dashboard': 'ড্যাশবোর্ড', 'portal.profile': 'ব্যক্তিগত প্রোফাইল', 'portal.company': 'কোম্পানি প্রোফাইল',
  'portal.membership': 'সদস্যপদ', 'portal.invoices': 'ইনভয়েস', 'portal.payments': 'পেমেন্ট ইতিহাস', 'portal.renewal': 'নবায়ন',
  'portal.documents': 'ডকুমেন্টস', 'portal.notifications': 'নোটিফিকেশন', 'portal.events': 'ইভেন্ট',
  'footer.rights': 'সর্বস্বত্ব সংরক্ষিত।', 'contact.title': 'যোগাযোগ',
};
