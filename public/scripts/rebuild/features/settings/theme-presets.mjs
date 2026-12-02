export const THEME_PRESETS = [
  { id: 'paper', name: 'Paper Warm', sub: '따뜻한 종이색 · 기본', colors: { bg:'#f1ece3', surface:'#fffaf2', text:'#201a15', accent:'#7a4f2d', readerBg:'#fbf6ed', readerText:'#2a2118' } },
  { id: 'graphite', name: 'Graphite Amber', sub: '차분한 흑연색 · 부드러운 앰버', colors: { bg:'#17191d', surface:'#22252b', text:'#ebe3d9', accent:'#dca05d', readerBg:'#15171a', readerText:'#e1d9ce' } },
  { id: 'olive-gray', name: 'Olive Paper', sub: '녹회색 저채도', colors: { bg:'#e8e7df', surface:'#f7f6ef', text:'#20211d', accent:'#6b705c', readerBg:'#f4f3ea', readerText:'#24251f' } },
  { id: 'stone', name: 'Soft Stone', sub: '중성 회갈색', colors: { bg:'#e9e5dc', surface:'#f8f5ef', text:'#211f1b', accent:'#7a6654', readerBg:'#f4f1ea', readerText:'#25221e' } },
  { id: 'charcoal', name: 'Charcoal Amber', sub: '짙은 차콜 · 절제된 앰버', colors: { bg:'#121416', surface:'#1d2023', text:'#eee8df', accent:'#d99552', readerBg:'#0f1113', readerText:'#ded8cf' } },
  { id: 'moss-dark', name: 'Moss Amber', sub: '저채도 이끼색 · 눈부심 억제', colors: { bg:'#151a16', surface:'#20261f', text:'#e5e2d8', accent:'#d29a5d', readerBg:'#121612', readerText:'#dad7cc' } },
  { id: 'sepia-dark', name: 'Sepia Dark', sub: '갈색 야간 독서', colors: { bg:'#1d1712', surface:'#261f18', text:'#eadfce', accent:'#d69a58', readerBg:'#17120e', readerText:'#dfd2bf' } },
  { id: 'blue-gray', name: 'Blue Gray', sub: '차분한 청회색', colors: { bg:'#e8edf0', surface:'#f7fafb', text:'#1d2225', accent:'#587182', readerBg:'#f3f6f7', readerText:'#20272b' } },
  { id: 'rose-mist', name: 'Rose Mist', sub: '장밋빛 종이 · 산딸기 강조', colors: { bg:'#f2e5eb', surface:'#fff5f8', text:'#36232c', accent:'#9e3d67', readerBg:'#fff2f6', readerText:'#3b2731' } },
  { id: 'lavender', name: 'Lavender', sub: '연보라 · 자수정', colors: { bg:'#ece7f6', surface:'#faf7ff', text:'#30243e', accent:'#7950a1', readerBg:'#f6f1ff', readerText:'#342a43' } },
  { id: 'sky-blue', name: 'Sky Blue', sub: '맑은 하늘색 · 코발트', colors: { bg:'#e1edf8', surface:'#f5faff', text:'#20344a', accent:'#255faf', readerBg:'#eef7ff', readerText:'#24374a' } },
  { id: 'mint-garden', name: 'Mint Garden', sub: '민트 · 청록', colors: { bg:'#e1f0e9', surface:'#f4fff9', text:'#20392f', accent:'#237967', readerBg:'#edf9f2', readerText:'#253e32' } },
  { id: 'peach-coral', name: 'Peach Coral', sub: '복숭아빛 · 코랄', colors: { bg:'#f7e6dc', surface:'#fff8f1', text:'#432d28', accent:'#b84b37', readerBg:'#fff2e8', readerText:'#443129' } },
  { id: 'midnight-blue', name: 'Midnight Blue', sub: '깊은 남색 · 달빛 파랑', colors: { bg:'#0e1829', surface:'#18263c', text:'#e3edff', accent:'#8dbaff', readerBg:'#101d31', readerText:'#dce8fc' } },
  { id: 'deep-teal', name: 'Deep Teal', sub: '밤의 청록 · 아쿠아', colors: { bg:'#102222', surface:'#193333', text:'#def4ed', accent:'#6ed2c3', readerBg:'#112a29', readerText:'#d6ece7' } },
  { id: 'plum-night', name: 'Plum Night', sub: '짙은 자두색 · 라일락', colors: { bg:'#23192e', surface:'#33253f', text:'#f1e6fa', accent:'#c9a6ff', readerBg:'#281c34', readerText:'#e9dcf5' } },
  { id: 'forest-night', name: 'Forest Night', sub: '숲의 녹색 · 연두빛', colors: { bg:'#162118', surface:'#243329', text:'#e8f1df', accent:'#b4cf83', readerBg:'#19281d', readerText:'#e0ead7' } },
  { id: 'wine-night', name: 'Wine Night', sub: '와인빛 · 부드러운 분홍', colors: { bg:'#2b1822', surface:'#3d2533', text:'#f7e6ed', accent:'#f0a8bc', readerBg:'#2e1b26', readerText:'#efdee6' } },
  { id: 'munloom-day', name: 'Munloom Day', sub: 'Light · Periwinkle', colors: { bg:'#e9eef7', surface:'#f8faff', text:'#1c2739', accent:'#405c98', readerBg:'#f4f7fc', readerText:'#24324a' } },
  { id: 'munloom-night', name: 'Munloom Night', sub: 'Dark · Periwinkle', colors: { bg:'#161c24', surface:'#202936', text:'#e0e8f8', accent:'#8ea6de', readerBg:'#151c26', readerText:'#dce5f5' } }
];
// Retired presets remain resolvable, but no longer crowd the picker.
export const THEME_PRESET_GROUPS = [
  { mode:'light', name:'라이트 모드', ids:['munloom-day','paper','olive-gray'] },
  { mode:'dark', name:'다크 모드', ids:['munloom-night','graphite','deep-teal'] }
];
export const VISIBLE_THEME_PRESETS = THEME_PRESET_GROUPS.flatMap(group=>group.ids.map(id=>THEME_PRESETS.find(p=>p.id===id)));

