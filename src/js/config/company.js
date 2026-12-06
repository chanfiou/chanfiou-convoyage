export const COMPANY = {
  name: 'Chanfiou Entreprise',
  tagline: 'Le convoyeur des garages, concessions et loueurs',
  legalForm: 'Entreprise individuelle',
  siret: 'SIRET à compléter',
  phone: '+33 6 00 00 00 00',
  email: 'contact@example.com',
  city: 'À compléter',
  insurance: {
    provider: 'RC Professionnelle + garantie véhicule confié',
    coverage: 300000,
  },
  responseDelayHours: 2,
  supportHours: 'Du lundi au samedi, 7h – 20h',
  adminAccessCode: '0000',
};

export const PAYMENT = {
  method: 'Virement bancaire',
  holder: 'Prénom Nom',
  bank: 'Revolut Pro',
  iban: 'FR7630006000011234567890189',
  bic: 'TESTFRPP',
};

export const COMMITMENTS = [
  {
    icon: 'truck',
    title: 'Un seul interlocuteur',
    text: 'Je conduis moi-même chaque véhicule. Pas de sous-traitant, pas de convoyeur inconnu.',
  },
  {
    icon: 'camera',
    title: 'Procès-verbal opposable',
    text: 'État des lieux signé et photos horodatées au départ et à l’arrivée, pour clore les litiges.',
  },
  {
    icon: 'receipt',
    title: 'Facturation électronique',
    text: 'Factures au format Factur-X déposées sur plateforme agréée, prêtes pour votre comptabilité.',
  },
  {
    icon: 'shield',
    title: 'Véhicule assuré 300 000 €',
    text: 'RC professionnelle et garantie du véhicule confié pendant tout le trajet.',
  },
  {
    icon: 'route',
    title: 'Péages et carburant inclus',
    text: 'Le prix du devis est le prix final. Aucun frais de route ajouté après coup.',
  },
  {
    icon: 'clock',
    title: 'Réponse en 2 heures',
    text: 'Toute demande reçue en journée reçoit une confirmation dans les 2 heures.',
  },
];

// Entité de médiation de la consommation désignée (obligation des articles
// L612-1 et L616-1 du code de la consommation).
export const MEDIATION = {
  name: 'ANM Consommation',
  addressLine: '25 allée Rose Dieng Kuntz',
  postalCode: '75019',
  city: 'Paris',
  website: 'www.anm-conso.com',
};

export const PRO_ARGUMENTS = [
  'Remise automatique dès 3 convoyages par mois, sans compte à créer.',
  'Transferts inter-sites, restitutions de leasing, navettes atelier et contrôle technique.',
];

export const SERVICES = [
  {
    title: 'Convoyage par la route',
    text: 'Je conduis moi-même votre véhicule du point A au point B, en propre, sans sous-traitance.',
  },
  {
    title: 'Concessions et loueurs',
    text: 'Transferts inter-sites, livraisons client, restitutions de leasing, rapatriements de location.',
  },
  {
    title: 'Jockeyage et navette atelier',
    text: 'Prise en charge et retour du véhicule chez le garage, le contrôle technique ou le carrossier.',
  },
];
