/** Review / reply text banks (FR, AR, EN and Tunisian Derja) used by the seed. */

export const REVIEW_TEXTS: Record<'high' | 'mid' | 'low', Record<'fr' | 'ar' | 'en', string[]>> = {
  high: {
    fr: [
      'Super adresse ! Le service est rapide et le personnel adorable. Je reviendrai.',
      'Le meilleur capucin du quartier, et la terrasse est très agréable en fin de journée.',
      'Cadre magnifique, prix corrects et menu toujours à jour sur le QR code. Bravo.',
      'Tout était frais et bien présenté. Mention spéciale pour la citronnade maison.',
      'On y va chaque week-end en famille, jamais déçus. Les enfants adorent les crêpes.',
      'Endroit calme pour travailler, bon wifi et prises partout. Le café est excellent.',
      'Accueil chaleureux, portions généreuses. Rapport qualité-prix imbattable.',
      'Behi barcha ! Qahwa mriguela w el service nadhif. Nansa7 bih.',
    ],
    ar: [
      'مكان رائع وخدمة ممتازة، القهوة لذيذة جدًا والأسعار معقولة.',
      'أحسن تاي بالبندق في المنطقة، والتراس مريح برشا.',
      'بلاصة تحفة، الخدمة سريعة والعباد ظراف. نرجعلها أكيد.',
      'أكل طازج وطعم أصيل، أنصح به للعائلات.',
    ],
    en: [
      'Lovely spot, friendly staff and great coffee. The QR menu made ordering really easy.',
      'Beautiful terrace and fair prices. The mint tea with pine nuts is a must.',
      'Great place to work for a few hours: fast wifi, quiet, good espresso.',
      'Fresh food, generous portions and a warm welcome. Highly recommended.',
    ],
  },
  mid: {
    fr: [
      "Bon dans l'ensemble, mais l'attente était un peu longue à l'heure de pointe.",
      'Cadre sympa, boissons correctes. Les prix ont un peu augmenté.',
      'Correct sans plus. Le service pourrait être plus attentif.',
      'Bonne ambiance les soirs de match, mais difficile de trouver une table.',
      'Mouch khayeb, ama el service chwaya bati. El qahwa behia.',
    ],
    ar: [
      'المكان باهي أما الخدمة شوية بطيئة وقت الزحمة.',
      'لا بأس به، الأسعار مرتفعة قليلًا مقارنة بالجودة.',
      'الأجواء حلوة لكن الموسيقى عالية شوية.',
    ],
    en: [
      'Decent place. Drinks were good but service was slow on a busy evening.',
      'Nice setting, average food. A bit pricey for what you get.',
      'Good for a quick coffee, nothing special otherwise.',
    ],
  },
  low: {
    fr: [
      'Déçu cette fois : commande arrivée froide et longue attente.',
      "Trop bruyant et service désorganisé. Dommage, l'endroit a du potentiel.",
      'Prix élevés pour des portions réduites. Je ne pense pas revenir.',
    ],
    ar: ['تجربة مخيبة، انتظرنا كثيرًا والطلب وصل باردًا.', 'الخدمة ضعيفة والمكان مزدحم جدًا.'],
    en: [
      'Disappointing visit: long wait and the order came out cold.',
      'Overpriced and noisy. The staff seemed overwhelmed.',
    ],
  },
};

export const REPLY_TEXTS: Record<'high' | 'mid' | 'low', string[]> = {
  high: [
    'Merci beaucoup pour votre avis ! Toute l’équipe est ravie de vous avoir régalé. À très bientôt.',
    'Un grand merci, votre retour nous fait chaud au cœur. On vous attend pour le prochain café !',
    'شكرًا جزيلًا على كلماتك الطيبة، مرحبا بيك في كل وقت.',
    'Thank you so much! We are glad you enjoyed your visit — see you soon.',
  ],
  mid: [
    'Merci pour votre retour. Nous renforçons l’équipe aux heures de pointe pour réduire l’attente.',
    'Merci d’avoir pris le temps de nous écrire. Nous prenons note de vos remarques pour nous améliorer.',
    'شكرًا على ملاحظتك، نعمل على تحسين سرعة الخدمة.',
  ],
  low: [
    'Nous sommes désolés pour cette expérience. Ce n’est pas le niveau que nous visons : écrivez-nous, nous aimerions nous rattraper.',
    'Toutes nos excuses pour l’attente et la commande froide. Nous avons fait le point avec l’équipe.',
  ],
};

export const GUEST_NAMES = [
  'Ahmed',
  'Mariem',
  'Skander',
  'Olfa',
  'Bilel',
  'Emna',
  'Walid',
  'Rania',
  'Firas',
  'Cyrine',
] as const;

export const ORDER_NOTES = [
  'Sans sucre svp',
  'Bien chaud, merci',
  'Allergie aux fruits à coque',
  'Harissa à part',
  'Avec des glaçons',
  null,
  null,
  null,
  null,
] as const;
