// Ready-made questions. In a `vote` group everyone picks one of the friends, whose photo becomes the answer.
export const STARTERS = ['Celebrity Crush', 'Favourite Hobby', 'Favourite Sport', 'Favourite Club', 'Favourite Show',
  'Favourite Food', 'Favourite Musician', 'Favourite Song', 'Favourite Drink', 'Dream Car', 'Dream Vacation', 'Favourite App'];

export const GROUPS = [
  { name: 'Vote for a friend', vote: true, questions: [
    'Most Selfless', 'Funniest', 'Always Late', 'Best Dressed', 'Best Cook', 'Best Dancer', 'Best Advice', 'Smartest',
    'Most Dramatic', 'Biggest Foodie', 'Sleeps the Most', 'Always on Their Phone', 'Slowest to Reply', 'Most Competitive',
    'Most Likely to Be Famous', 'Most Likely to Be Rich', 'First to Get Married', 'Most Likely to Get Lost',
    'Most Likely to Cry at a Film', 'Who You Call First',
  ] },
  { name: 'Favourites', questions: [
    ...STARTERS, 'Favourite Film', 'Favourite Game', 'Favourite Colour', 'Favourite Animal', 'Favourite Season',
    'Favourite Snack', 'Favourite Subject', 'Favourite Player', 'Favourite Artist',
  ] },
  { name: 'Dreams', questions: ['Dream Job', 'Dream House', 'Dream Phone', 'Dream Date', 'Dream Superpower', 'First Thing You’d Buy if Rich'] },
  { name: 'About you', questions: [
    'Biggest Fear', 'Biggest Ick', 'Hidden Talent', 'Guilty Pleasure', 'Pet Peeve', 'Most Used Emoji', 'Childhood Cartoon',
    'Go-To Karaoke Song', 'Last Thing You Bought', 'Can’t Live Without', 'Current Mood', 'Early Bird or Night Owl',
  ] },
];
