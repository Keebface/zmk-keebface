// Texts that explain the technical part of Keebface Studio: the ways to get firmware (the chooser behind
// Get firmware) and the Help dialog. Plain data, so that tests can check it and facts that may change
// live in one place.
//
// Text markup, applied after escaping: **bold**, `file name`, [text](https://address) for an outside page and
// [text](#section-item) for a link into this help.

/** Facts that are not settled yet: change them here and every text follows. */
export const facts = {
  // Measured once: a Corne with nice!view, about 9 minutes on an Apple M3 with the container already present.
  localFirstBuild:'about 10 minutes',
  localScript:'build-local.sh',
  // Switch off when the ready-made firmware does not carry ZMK Studio support.
  zmkStudio:true,
  readyKeyboards:'Corne (5 or 6 columns) or Lily58 with nice!nano v2, with nice!view or 128 × 32 OLED displays',
}

/** The ways to get firmware, in the order the chooser shows them. Each field is one short text. */
export function routes(f = facts) {
  return [
    {id:'ready', name:'Ready-made firmware', badge:'Easiest',
      what:'Files built by Keebface for common keyboards. You copy one file onto each half.',
      who:'A first flash on a supported keyboard: '+f.readyKeyboards+'.',
      needs:'The keyboard and a USB cable that carries data. No account, no build.',
      time:'About 5 minutes.',
      keymap:'Replaced: the keyboard gets the stock keymap or Miryoku. '+(f.zmkStudio
        ? 'Change keys afterwards in [ZMK Studio](#glossary-zmk-studio), without a build.'
        : 'To keep your own keymap, use one of the other ways.'),
      replaces:true,
      actions:[{id:'ready', label:'Use ready-made firmware', primary:true}]},
    {id:'github', name:'Build on GitHub',
      what:'Keebface Studio makes a folder. You put it in a GitHub repository, GitHub builds the firmware, and you download it.',
      who:'Your own keymap, or any keyboard ZMK supports.',
      needs:'A free GitHub account.',
      time:'About 15 minutes the first time. Each build takes a few minutes.',
      keymap:'Kept: use your own keymap file, or choose the stock keymap or Miryoku.',
      actions:[{id:'repo', label:'New repository'}, {id:'add', label:'Add to my zmk-config'}]},
    {id:'fork', name:'Add to my Miryoku fork',
      what:'Keebface Studio lists the few files and lines to add to your fork of `miryoku_zmk`.',
      who:'People who build Miryoku from their own fork.',
      needs:'A GitHub account and your fork of `miryoku_zmk`.',
      time:'A few minutes to add the lines. Then your fork builds as usual.',
      keymap:'Kept: your Miryoku configuration stays as it is.',
      actions:[{id:'fork', label:'Add to my fork'}]},
    {id:'local', name:'Build on my computer',
      what:'The same folder as Build on GitHub, with a script, `'+f.localScript+'`, that builds it on your computer.',
      who:'People who want to build without GitHub.',
      needs:'Docker, or a ZMK build environment you already have, and up to 6 GB of free disk space.',
      time:'The first build downloads ZMK and takes '+f.localFirstBuild+'. Later builds take seconds to a few minutes.',
      keymap:'Kept: the same choice as Build on GitHub.',
      actions:[{id:'local', label:'Get the folder'}]},
  ]
}

/** Help sections. An item's `button` names the header button it explains. */
export function helpSections(f = facts) {
  return [
    {id:'about', title:'What Keebface is', items:[
      {id:'what', text:'Keebface shows animations and status widgets on the displays of a split keyboard that runs ZMK. Keebface Studio, this page, is where you design them.'},
      {id:'once', text:'You put Keebface firmware on the keyboard once. After that you change the design from this page, live.'},
    ]},
    {id:'buttons', title:'The buttons at the top', items:[
      {id:'connect', button:'connect', term:'Connect keyboard',
        text:'Shows the design on the keyboard while you edit, over a USB cable. It needs Chrome or Edge on a computer, and Keebface firmware with live mode (the ready-made firmware has it). Plug in the central half: usually the left one. The other half gets its design through the central half; this has not been tried on a keyboard yet.'},
      {id:'keep', button:'keep', term:'Save to keyboard',
        text:'Stores the design on the keyboard, so that it stays after unplugging. Without it the keyboard goes back to its stored design when it restarts. Only visible while a keyboard is connected.'},
      {id:'open', button:'open', term:'Open',
        text:'Loads a design file from your computer. A design that contains a keymap or names a repository asks before keeping them.'},
      {id:'save', button:'save', term:'Save design',
        text:'Downloads the design as a file to your computer. Nothing is uploaded. This browser also keeps your last design by itself.'},
      {id:'firmware', button:'firmware', term:'Get firmware',
        text:'Shows the ways to get Keebface firmware onto the keyboard, side by side: ready-made files, a build on GitHub, your Miryoku fork, or a build on your computer.'},
    ]},
    {id:'glossary', title:'Words used here', items:[
      {id:'firmware', term:'Firmware', text:'The program that runs on the keyboard. It reads the keys and draws the displays.'},
      {id:'flash', term:'Flash', text:'Putting new firmware on the keyboard. It replaces the firmware that was there.'},
      {id:'bootloader', term:'Bootloader', text:'A small program on the controller that takes new firmware. Double-tap the reset button and it shows up on your computer as a USB drive, named NICENANO on a nice!nano. Copying a .uf2 file onto that drive flashes it.'},
      {id:'uf2', term:'.uf2 file', text:'A firmware file in the format the bootloader drive takes. Each half gets its own file.'},
      {id:'half', term:'Half and central half', text:'Each half of a split keyboard has its own controller. The central half, usually the left one, talks to your computer. The other half, the peripheral, talks to the central half.'},
      {id:'keymap', term:'Keymap', text:'Which key types what, on which layer. It is part of the firmware.'},
      {id:'zmk', term:'ZMK', text:'The open-source keyboard firmware that Keebface adds to. Keebface is not part of the ZMK project.'},
      {id:'zmk-studio', term:'ZMK Studio', text:'The ZMK project\'s own tool to change keys on a running keyboard, at [zmk.studio](https://zmk.studio). It is a separate tool, not part of Keebface, and it works only with firmware that includes it.'},
      {id:'live', term:'Live mode', text:'A part of Keebface firmware that lets this page send the design over USB, so that you see changes on the keyboard without a new flash.'},
    ]},
    {id:'trouble', title:'Something went wrong', items:[
      {id:'drive', term:'No drive appears', text:'Double-tap the reset button faster. Use a cable that carries data: some cables only charge.'},
      {id:'pair', term:'The halves do not find each other', text:'When only one half types, or one display stays blank after flashing: flash the settings reset file onto both halves, then the firmware again. The last step of Get firmware offers the file. This also removes the Bluetooth pairings with your computers; pair them again afterwards.'},
      {id:'connect', term:'Connect shows no keyboard, or it does not answer', text:'The firmware needs live mode: the ready-made firmware has it. When two ports are listed, pick the other one.'},
      {id:'blank', term:'The display went blank', text:'It sleeps after five minutes without a key press, to save battery. A key press wakes it.'},
    ]},
    {id:'privacy', title:'Your data', items:[
      {id:'local', text:'This page runs in your browser. There is no account and no tracking, and your design is not uploaded.'},
      {id:'files', text:'Ready-made firmware files are downloaded from this site and checked before they are offered.'},
    ]},
  ]
}

const escape = text => String(text).replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'})[c])

/** Escapes text, then applies the markup described at the top of this file. */
export function markup(text) {
  return escape(text)
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\[([^\]]+)\]\((https:\/\/[\w./-]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
    .replace(/\[([^\]]+)\]\(#([a-z]+-[a-z0-9-]+)\)/g, '<button type="button" class="ask" data-help="$2">$1</button>')
}

/** The Help dialog's body; each item has the id `help-<section>-<item>` to scroll to. */
export function renderHelp(sections = helpSections()) {
  return sections.map(s => `<section class="help-section" id="help-${s.id}" aria-labelledby="help-${s.id}-title">
    <h3 id="help-${s.id}-title">${escape(s.title)}</h3>
    ${s.items.map(i => `<div class="help-item" id="help-${s.id}-${i.id}" tabindex="-1">${i.term ? `<b>${escape(i.term)}</b>` : ''}<p>${markup(i.text)}</p></div>`).join('')}
  </section>`).join('')
}

const actionIcon = {ready:'download', repo:'upload', add:'copy', fork:'copy', local:'download'}

/** The chooser's cards. `icon(name)` draws an icon; facts come first, so the trade-offs are read before the buttons. */
export function renderRoutes(list = routes(), icon = () => '') {
  const fact = (label, text, className = '') => `<p class="fact ${className}"><span class="label">${label}</span>${markup(text)}</p>`
  return `<div class="routes">${list.map(r => `<section class="route${r.badge ? ' easiest' : ''}" aria-labelledby="route-${r.id}">
    <h3 id="route-${r.id}">${escape(r.name)}${r.badge ? ` <span class="badge ok">${escape(r.badge)}</span>` : ''}</h3>
    <p class="what">${markup(r.what)}</p>
    ${fact('For', r.who)}${fact('You need', r.needs)}${fact('Time', r.time)}
    ${fact('Your keymap', r.keymap, r.replaces ? 'replaces' : 'keeps')}
    <div class="route-actions">${r.actions.map(a => `<button type="button" data-route="${a.id}"${a.primary ? ' class="primary"' : ''}>${icon(actionIcon[a.id])}${escape(a.label)}</button>`).join('')}</div>
  </section>`).join('')}</div>`
}
