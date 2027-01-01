/**
 * End-user "What's New" entries — NEWEST FIRST. The pre-commit hook stamps
 * `version` with today's date on commit, so a placeholder is fine.
 * Nothing users would notice? Skip the entry and put `[whats-new: none]` in the
 * commit message.
 */
export const WHATS_NEW = [
  {
    version: '2027.01.01.2',
    date: 'January 2027',
    items: [
      'Alexa can now answer as you. Say “Alexa, ask ranch hive to link my voice”, then type the six digits the Echo reads out into Settings, Alexa voice. Until then an Echo answers as the household. Deleting, messaging people, money, jobs and Journal never open by voice, and anything it adds waits for a spoken yes.',
    ],
  },
  {
    version: '2027.01.01.1',
    date: 'January 2027',
    items: [
      'The fridge now shows household tasks in its chores list. With nobody in front of it, it shows everyone’s chores and tasks. When it recognizes you, it shows yours plus the household’s, and goes back to everyone’s when you walk away.',
    ],
  },
  {
    version: '2027.01.01',
    date: 'January 2027',
    items: [
      'On a household screen, Calendar, Tasks, Notes, Folks, Job Search, Land, Flight Watch and Auction Watch open as the person the camera recognizes, with no password. When nobody is in view they go back to the household. Journal, Side Quest and Finances never show on a household screen.',
      'Folders show six apps at a time. A folder with more has pages: swipe, or tap the dots or arrows under the apps. The groups in the App Library work the same way. A colored dot means something is waiting on a page you can’t see.',
    ],
  },
  {
    version: '2026.12.31',
    date: 'December 2026',
    items: [
      'Hive has themes. Settings, Theme & home screen has fifteen in five categories: the original, painted worlds, all one color, playful and easy to read. Pick one and all of Hive changes on that device, the Hive apps inside it too. If you change nothing, Hive looks the way it always has.',
      'Four themes are painted worlds: Rain City, Firefly Ranch, Deep Sea and Snow Village. App icons there are paper lanterns that light up only when something in them is waiting, and ticking a chore sends its lantern up into the sky.',
      'The household’s owner can change what a TV or fridge screen wears from a phone: Settings, Household screen, Theme.',
      'Every earlier wallpaper is still here, with ten new paintings next to them.',
    ],
  },
  {
    version: '2026.12.27.1',
    date: 'December 2026',
    items: [
      'Ticking a task off now reaches Google Tasks no matter who ticks it, including a housemate or a household screen. Hive also checks Google every five minutes, so a change in either place shows up in the other without anyone opening Tasks. If a task was changed in Google more recently, Hive keeps Google’s version.',
      'Giving a task to a person puts it on their own Google account, and giving it back to the household puts it back on the household one. If they have no Google account linked, it stays where it is and the task says so.',
      'Household screens can open Calendar now. They show the household calendar (whatever people share, including the household Google account) and can look but not change anything.',
      'Household screens can open Tasks now. They show the household’s tasks and backlog plus each person’s own tasks (never their Google accounts), and new tasks added on a screen go to the household Google account the next time someone opens Tasks.',
    ],
  },
  {
    version: '2026.12.27',
    date: 'December 2026',
    items: [
      'Household tasks now go to the household Google account (household@ or ranch@) instead of staying in Hive only. In Tasks, “Household” and “Backlog” are now one thing: the household backlog.',
    ],
  },
  {
    version: '2026.12.23.10',
    date: 'December 2026',
    items: [
      'Apps you make in Live Canvas show up in Hive by themselves. When one goes live it gets its own icon on your home screen, and it opens inside Hive like the rest.',
    ],
  },
  {
    version: '2026.12.23.9',
    date: 'December 2026',
    items: [
      'Chores are in one list everywhere. The Fridge Board and the chore and to-do widgets now show farm chores, Hive Tasks and LearnLeaf work together, and you can tick any of them right there.',
      'When the fridge recognizes who is looking, it says so once, in the greeting, instead of twice.',
      'Tasks can remind you. Open a task or a project, pick a time under “Remind me” (in an hour, tonight at 9, tomorrow at 8, or any time), and your phone buzzes then, even in quiet hours. Tasks with a reminder show a bell.',
    ],
  },
  {
    version: '2026.12.23.8',
    date: 'December 2026',
    items: [
      'New tasks sort themselves into your projects. Type “fix the chicken waterer” and it lands in the right one; you see the project in the preview before you add. New calendar events from the Ask bar go into the calendar they belong to.',
      'Adding a task is much faster. Hive no longer waits on Google before it says “added”, and the + sheet adds what you see without a second press.',
    ],
  },
  {
    version: '2026.12.23.7',
    date: 'December 2026',
    items: [
      'Notes can be asked too. Type a question in the Notes bar (“what was the gate code”, “tick milk on my grocery list”) and Hive reads your cards and drafts the change for you to confirm. Typing a plain note still adds a card.',
    ],
  },
  {
    version: '2026.12.23.6',
    date: 'December 2026',
    items: [
      'Flight Watch has an Ask button. Ask which watches are on, or tell it “watch Denver to Tampa in March under $250” and confirm the draft. It never books anything.',
      'Finances and Job Search can be asked too. Ask where you could pay less, or what needs a follow-up and have it draft one. These only read; nothing is changed or sent.',
    ],
  },
  {
    version: '2026.12.23.5',
    date: 'December 2026',
    items: [
      'Ask bars can answer now. In Tasks, Calendar and Auction Watch, type a question (“what is due Friday”, “move the hay tasks to Monday”) and Hive opens a chat that looks things up and drafts changes for you to confirm. Plain adds still work instantly.',
      'GalaxyFarm’s Ask box can hand a question to Hive (“Ask Hive about this”), which looks up the farm and drafts changes for you to confirm.',
      'You can attach a screenshot, dictate, and tell Hive to remember things (“Mom is Linda”). The brain button in the chat shows what it remembers and lets you forget any of it.',
    ],
  },
  {
    version: '2026.12.23.4',
    date: 'December 2026',
    items: [
      'Live Canvas is on the home screen. Say what you want built and a team of agents builds it on the real running app while you watch, point and comment. Hold the icon for the factory floor, where every app’s team works at its own station. Being signed in to Hive signs you in there.',
      'Flight Watch always checks calendars now, and never suggests a flight for someone who has a trip, whether it is a Wander trip or time out of town on their calendar.',
      'A new “Visiting” setting on a watch says who is being visited (usually Nate flying to you). Their calendar is checked too, so Nate is not offered a trip here while you are out of town.',
      'Clashes are judged. A trip, a wedding or a meeting on the flight itself is a hard stop and the chance is left out. Dinner at the host’s or a meeting during the stay can be worked around, so the chance shows up with a note saying what to work around. When a title alone doesn’t settle it, Hive asks Claude, and falls back on its rules if Claude can’t answer.',
    ],
  },
  {
    version: '2026.12.23.3',
    date: 'December 2026',
    items: [
      'Flight Watch now says plainly when fares aren’t connected, and when they are, a chance shows the real flight numbers and times both ways, with the round-trip price.',
      'Auction Watch matches the approved belt design now: a lane for each thing you want with a gavel dock, cardboard boxes with a site-colored tape and a shipping label on the corner, an orange “next to hit the gavel” ticket, a skip-ahead slider, and a full shipping label with a big countdown and barcode.',
      'Picked locations, conditions and times in Auction Watch fill with the site color and a check mark, with a line saying exactly which locations are allowed. Your filters and “Not interested” follow you to every device, and new watches start with your filters.',
      'Auction Watch’s shipping label peels off the box and goes back on again even when your computer has animations turned off (Windows does this under “Animation effects”). It used to just pop up. With animations off the peel is a gentle slide instead of the full flip, and the “next to close” ticket peels too.',
      'On the task boards, a task waits in the backlog until an agent claims it, and then its name is on it. New Ticket Booth tickets go to their app’s backlog by themselves.',
    ],
  },
  {
    version: '2026.12.23.2',
    date: 'December 2026',
    items: [
      'Folks brings in a big contacts file in small batches now, shows how far along it is, and says what went wrong if it stops. People already added are skipped when you try the file again.',
      'Each app can have a task board that Claude’s agents work from: they take the top task, say what they are doing, have to say how they checked it, and wait for your yes before anything goes live. Ask Claude “what’s on the board?” to see one.',
    ],
  },
  {
    version: '2026.12.23.1',
    date: 'December 2026',
    items: [
      'Auction Watch lists the locations each site has lots in, and you pick which ones to allow, as many as you like. Your picks are saved on your watches too, so phone alerts only come for lots in places you allow.',
    ],
  },
  {
    version: '2026.12.22.7',
    date: 'December 2026',
    items: [
      'Auction Watch is new. Tell it in your own words what you are hunting for (like “a small touchscreen for an ESP32 project”) and Hive checks Nellis every 15 minutes, judges each lot by what it is rather than matching words, and pings your phone about good fits. Lots ride a belt toward the gavel as cardboard boxes with the name, price and place; tap one and its shipping label peels off with the condition, specs and the link to the listing. Each site has its own filters. Big Iron is watched too, with bids, asking prices and hours. Ritchie Bros blocks automated reading, so Hive can’t watch it. Hive only looks: it never bids or buys.',
      'New apps show up on your home screen by themselves now, at the end. An app you removed stays removed.',
      'Edit icon has 20 more symbols to pick from, and works on Hive’s own apps too.',
    ],
  },
  {
    version: '2026.12.22.6',
    date: 'December 2026',
    items: [
      'Flight Watch fits a phone screen now and the best price is marked. Each chance says in words whether the price is the lowest Hive has seen or high for those dates.',
      'Flight Watch has a map now. Every open chance is a route from your airport on a quiet world map that shows where it is day and night right now. Solid routes are under your top price, dashed ones are over it. Tap a price to open the chance: the flights its last search found (airline, flight, times, stops, price), how its price compares with earlier checks once there are three, and a Book on Google Flights link. Nothing is booked for you.',
      'Search now checks one watch’s fares right away, under the same monthly search limit as the morning look, and the page says how many of the month’s searches are used. Airports in the watch form suggest as you type, so you can type a city as well as a code.',
    ],
  },
  {
    version: '2026.12.22.5',
    date: 'December 2026',
    items: [
      'Tasks opens on a live board now. Tap the circle to finish a task (with a burst of light), tap a face to give it to someone, swipe a task right to move it on or left to step back, or hold it to drag onto a dock of statuses and people. A ring shows how much is finished, the top line says how much is up for grabs, and what your household does shows up within 30 seconds.',
    ],
  },
  {
    version: '2026.12.22.4',
    date: 'December 2026',
    items: [
      'Brain is a honeycomb now. Each project is a cluster of glass cells with a cell for every session. A cell that needs you glows coral, and a working cell shows exactly what its session is doing right now: what kind of step it is, the step in plain words and how long ago. It goes quiet when a session has said nothing for five minutes. Drag, pinch or use the buttons to move around, tap a cell to open it, and Next ask flies you to what needs you.',
      'Finances is a paper receipt now. Every recurring charge is a printed line with a dotted leader to its price. Swipe a line sideways, or press its X, to strike it out and see what you would save (nothing is canceled). Drag the line under the total to look ahead through the next 30 days and light the charges that land by then, switch between by cost and by date, and tap a line for its details.',
    ],
  },
  {
    version: '2026.12.22.3',
    date: 'December 2026',
    items: [
      'Job Search Applications is a mountain trail now. Interested is at the bottom and Offer is at the summit, and every application is a token you drag to the next stop. The arrow in a stop\'s list and the stepper in an application do the same without dragging. Tap a token to open it.',
      'Notes is a card drawer now. A steel drawer of index cards stands in front of the real sky: the front card is readable, older ones peek behind it. Drag up or down to flip, swipe sideways to change drawer (a drawer is a label), tap the front card to open it. Spread lays them out as tiles, and every gesture has a button. Type in the bar to add a card.',
    ],
  },
  {
    version: '2026.12.22.2',
    date: 'December 2026',
    items: [
      'Settings has a patch bay at the top. Each linked Google account is a jack on a metal panel, and Calendar, Tasks and Household are jacks below it. Tap an account, then a tool, to plug it in or unplug it, and a sentence tells you who can see what. Unlinking, the account details and a list of every connection are one tap away.',
      'Flight Watch is in the chatbot now. Ask what you are watching (with where you fly from, where to, what for, the top price and the nights), add a watch, change one (rename it, change its price or nights, turn it off or archive it) or delete one. Claude shows you the change first and saves it only when you say yes. It never books or buys a flight: approving a chance in Flight Watch is still what makes a trip.',
    ],
  },
  {
    version: '2026.12.22.1',
    date: 'December 2026',
    items: [
      'Wren\'s Workshop is now a house at dusk or noon, whatever the real time is. Windows glow where Wren is; tap one to open that room. Slide the sky to see other hours. You can pick which Wren alerts you get in the Hall, and turn them all off in Settings, Notifications.',
    ],
  },
  {
    version: '2026.12.22',
    date: 'December 2026',
    items: [
      'The Calendar day is now a sky. The dial sits on the real sky for that day: the sun and moon where they really are (with the true moon phase), stars at night, and clouds, rain or snow from the saved weather. Drag the needle to scrub the day, tap an arc to open an event, tap the ring to add one. Buttons do the same: −1h, Now, +1h. Sunrise, sunset, moon and weather are folded behind “Sun, moon and weather”.',
      'Land is a calm aerial map now. Pick a wish list at the top and it says how many places fit. Each place is a pin with a ring for how well it matches, and the selected one shows its price and acres. Swipe the cards along the bottom (or tap the arrows) and the map moves to that place; tap a card to open it. Your rules are tucked under Change the rules until you want them, and places that miss a must stay hidden until you tap Show them. Paste a listing into the bar at the bottom to add it.',
      'Insights has a loupe. On the Click map, drag the glass loupe over a screen to read where people tap, where taps land on nothing and where they repeat. Drag along the day bars to see one day at a time, or use the arrows and Day buttons.',
      'Tasks are for the whole household now. A task can belong to you or to the household, and it has a project (Home, Farm, Kitchen…) and a status: Backlog, To do, Doing, Done. New Board and Backlog tabs sit next to your Deck. On a laptop, drag a card to another column; on a phone, tap a status tab or open the task. Anyone can pull from the Backlog (“Pull” puts it on you, “Take it” claims a household task nobody owns). Open a task to give it to someone, move it to another project or change its status. Press and hold to pick several and change them together. Everything has Undo, and deleted tasks wait in Projects, Recently deleted, for 30 days.',
    ],
  },
  {
    version: '2026.12.20',
    date: 'December 2026',
    items: [
      'The home screen is back to your icons and widgets. The island map is still there if you want it: Wallpaper & home screen, Home: Map.',
    ],
  },
  {
    version: '2026.12.18',
    date: 'December 2026',
    items: [
      'Wren’s app is a house now. Tap a room to go in: the Library has its interests, the Study its journal, the Bedroom its mood and needs, the Kitchen its activity and spending, the Garage its bench, the Attic its mind map and the Porch what it would like from you. You can see which room Wren is in right now. Its pictures hang on the Hall wall and its CAD files sit on a shelf in the Garage. The Living room is for chatting with Wren; guests can talk but not give orders, so chat never changes what Wren does. Pause is on every screen.',
      'Tasks is a deck now: one card at a time, most urgent first. Swipe right for done, left for later, up for tomorrow, or tap the buttons under it, and Undo takes any of them back. Tap a card to edit it. Tap List for every task (on a laptop the list sits beside the deck). Type in the bar at the bottom to add a task, or tap + to add a few at once.',
      'Calendar: your day is now a 24-hour dial. Each event is an arc in its calendar’s color, the sky-blue band shows daylight, and the middle says what’s on now or next. Tap an arc or the middle to open it, tap the ring to add something at that hour, and swipe sideways or tap the week strip to change days. The day’s list sits right under the dial, List shows the plain agenda, and Hours brings back the timeline for dragging. Type in the Ask bar (“lunch Fri 12 with Mom”) to see a draft, then Add.',
      'Land opens on a map now. Your matches are pins with their match score, and the places you want to be near have drive-time rings at your wish-list limit. Tap a pin or a card along the bottom and the place rises from below with Fit, Facts and Notes. Your musts are chips at the top (tap one to change it). Tap List for the ranked list. Wish list, Places and Finding work as before.',
      'Insights: a click map draws where people tap right on the real screen, by phone, tablet or laptop, with black dots where they tapped and nothing happened (tap a dot for who and when). Screens, Paths and Friction keep everything it showed before, and Claude gives a plain read of what gets in the way, with a button to make it a ticket. Personal apps stay blurred, and nothing anyone typed is ever shown.',
      'Notes is a pinboard now. Drag a note anywhere (on a phone, hold it first), pinch or use the zoom buttons, and tap Tidy to put every note back in a neat grid (Undo is right there). Pick a paper color for each note. Tap List for search, labels, the archive and quick add by typing. Where you put a note follows you to every device.',
      'Folks is now a night sky. You sit in the middle and your people are stars around you: the closer a star, the more recently you talked, and a ring means a birthday or other date is near. Tap a star to see them, tap again to open their page with Dates, Gifts, Notes and Touch. Gift ideas have a one-tap Mark bought. Tap List for Coming up, Reach out and the searchable people list.',
      'Settings reads like sentences now: “Open Hive to the home screen.” Tap the underlined words to change them. Light mode can go dark at night on its own (from 10 pm to 6 am, or the hour you pick). Search settings at the bottom; Account, Household, Connected and This device are one tap below.',
      'Finances: your recurring charges are now bubbles, each as big as what it costs a month, with the month total on top. Tap a bubble for its details and to mark it canceled; a red ring means the price went up or it charged after you canceled, a dashed one is a trial. Tap List for the plain list, and tap a day in the next 30 days to open that charge.',
      'Flight Watch: a new app that watches flights on the airlines you pick, between airports you pick, and looks for things worth flying to, like an airshow this weekend. It checks your calendar and the calendar of anyone you name (if they share it with the household), pings your phone, and says things like “Nate could fly Fri 7:00 PM and be back Mon 8:00 AM.” Tap Make a Wander trip to approve one. It never books or buys anything.',
      'Brain: your projects now orbit the brain. Whatever needs you glows, with a badge. Tap a project to fly in, tap a session to watch its steps live, and drag the timeline to replay the last day. Needs you, Usage and Knows are still there, and List shows it all as plain rows.',
      'Job Search, redesigned: Applications are now lanes (Interested, Applied, Interview, Offer). Drag a card to the next lane (on a phone, press and hold first), or tap its arrow, and Undo puts it back. Tap a card for its dossier: where it stands and anything Hive needs from you on top, then Fit, Resume, Packet and History. List shows the same applications as plain rows.',
    ],
  },
  {
    version: '2026.12.16',
    date: 'December 2026',
    items: [
      'Job Search: building a resume for a role now rewrites that application’s cover letter from the same job posting, so the two match.',
      'Job Search: tailored resumes and applications stay high-level now (role, skills, scope, outcomes) and shorten bullets that went deep into a project’s internals.',
      'Job Search: a tailored resume now leads with its PDF (a button that shows “Making your PDF…” while it compiles). The .tex or .docx moves to a smaller Source button.',
      'Job Search: new "Never mention" list in Profile. Resumes and applications skip those names, and anything marked proprietary or with a contract number.',
      'Job Search: tap anywhere on a match to open its posting. The Interested and Skip buttons still work on their own.',
      'Land: your wish list is now a real filter. Places found on their own that miss a must (outside your locations, over your max price, too few acres) are hidden from Matches, with a count and a Show them link, and are moved to Passed when you save a rule. Typing “TX, OK” as one location now means Texas or Oklahoma.',
      'Job Search: tailored resumes now also come as a PDF, made on your own computer. The .tex (or .docx) is still saved, so you can edit it.',
      'Job Search: on a tailored resume, tap any skill under “Asked for, but not in your resumes” to say Know it, Can learn quickly or No. Hive saves it to your profile skills and scores again.',
      'Job Search: a new Contract and freelance lane in Matches, from We Work Remotely, Jobicy, Himalayas, Remotive and Remote OK, with rates when posted, plus a list of platforms (Toptal, Gun.io, Arc.dev, Contra, Lemon.io) where you sign up yourself.',
      'Job Search: roles that break a must-have are hidden for good, with a collapsed “Hidden by your rules” list showing why. Roles asking for more than your years of experience plus a margin you choose (default 2) are hidden too; your years come from your resumes and you can edit them in Profile.',
      'Job Search: when good roles want a skill you haven’t told Hive about, it asks in one batch (Know it, Can learn quickly, No), remembers your answers, scores again, and only puts skills you know on a tailored resume.',
      'Job Search: Hive now points out companies you’ve applied to where it has no portal link or login, with one tap to add them. Status changes it finds in your email now ping you with the company and the new stage.',
      'Job Search: matching now reads each role’s full description, qualifications and requirements, not just the title. A requirement you clearly lack (a degree, a clearance, years of experience) caps the score, and blocked words are checked in the whole posting.',
      'Job Search: when Hive finds a company that could fit but can’t read its job board, it asks you for the careers page link (Profile, “Need your help”) and reads that page from then on.',
      'Job Search: Hive now finds companies for you. It suggests ones like your favorites that have open job boards, reads them every scan, and lists them in Profile where you can Prefer or Hide each.',
      'Job Search: a “Look again” button at the top of Matches runs a fresh search right away.',
      'Job Search: Hive now learns from what you mark Interested and Skip. Your choices shape how listings are scored, on top of what you typed in Profile.',
      'Job Search: USAJobs now uses your own account email as its contact, so it needs no setup beyond the key.',
      'Job Search: tell Hive how much each requirement matters (must have, important or nice to have). Work style set to must removes the wrong kind of role outright. The companies you list are first choices that get a boost, not the only ones searched.',
      'Job Search: Hive now also reads job sites with open access: Remotive and Remote OK right away, plus Adzuna, USAJobs and Google Jobs once their keys are added. Settings shows which are on.',
      'Job Search: when you change your profile or resumes, Hive re-scores your open listings in the background (one pass after a burst of edits) and drops any that hit a blocked word.',
      'Job Search: new “Words to block” in Profile. Roles with a blocked word (like avionics) in the title or description are dropped before scoring or alerts.',
      'Job Search: fixed the spreadsheet password import and the Overleaf project upload, which failed with “Hive couldn’t do that just now”.',
      'Job Search: choosing a resume or a spreadsheet to upload now works on iPhone (the file picker no longer greys out .xlsx and .zip files), and read errors say what to do.',
      'Job Search: resumes can now be your Overleaf LaTeX project (Menu, Download, Source, then upload the .zip). For each role Hive picks your closest version, rewrites only bullets, summary and skills with true experience, and hands back one .tex to drop into Overleaf. Your template and layout are untouched.',
      'Job Search: Settings can import every password from a tracking spreadsheet (.xlsx) into the sealed login vault. They are sealed on Hive’s server, never shown again, and Hive doesn’t read them aloud or log them.',
      'Job Search: an application nobody has answered in 4 months (you can change it in Settings, or turn it off) is marked an assumed rejection, kept apart from a real one. If the company writes back later, or you tap that they’re still considering you, it comes back.',
      'Job Search: upload several resumes (Word, PDF or text) in Profile. For any application, Hive builds a resume for that role from your own Word file, keeping your fonts and layout, using the posting’s keywords where they are true, and never adding experience you don’t have. You review and download it. Your older applications can be added too.',
      'Land: it now looks for places on its own. Each morning it reads the listing-alert emails in your Gmail (Zillow, Redfin, Realtor.com, LandWatch and more) and any feeds you add, scores new places against your wish list, drops ones that miss a must, and pings your phone about the good ones. There is a Look now button, one-tap sources that need no email (Federal land sales from the BLM, and United Country farm and ranch listings), and a plain list of the sites that can’t be crawled and why.',
      'Tasks: adding several tasks at once no longer makes copies of each one. They are added together and reach Google Tasks once.',
      'Brain: a new Live tab shows your Claude sessions as they work, step by step. Pick one to watch what it is doing, what it says between steps and its reasoning, with pauses marked. Only you can see yours.',
      'Land: a new app for finding land and homes. Tell it what you want as rules (at least 40 acres, a barn, away from neighborhoods, how many minutes from work), paste in listings you find, and it ranks them, says exactly which rule each one misses, and lists what to ask the seller.',
      'Land: roles from Job Search that you are interested in or applying for show up under Places, one tap to add. Land finds them on the map and shows the drive time from every listing.',
      'Land: add places like your work or a job you want, and every listing shows its drive time to each. Flood zone and homes within a mile come from public maps and are marked as such.',
    ],
  },
  {
    version: '2026.12.15',
    date: 'December 2026',
    items: [
      'New app: Job Search. Tell it the roles, places, companies and pay you want and paste your resume. Each morning it reads your job-alert emails and your target companies’ job boards, scores what it finds, and pings your phone with Interested and Skip. It writes the application from your resume, then tracks every reply in your email as a status history. Only you see yours.',
      'Settings: on a tablet, opening the on-screen keyboard no longer closes the screen code form (the layout was switching when the keyboard shrank the window).',
      'Tasks: add several at once. Type "today: Walmart, gas, CVS" then a new line "Friday: mow, clean house" and Claude reads it and makes one task per item, each due on its line’s day. A list under the box shows every task and its day before you press Add.',
      'Notes: Claude reads what you type, so "gate code 4417, groceries milk eggs" can become two notes, one a checklist. You see them before you press Add. If Claude is busy, Hive uses its simple rules instead.',
      'Tasks: type a task the way you would say it ("pay vet in 3 days", "order feed next week", "clean tack this weekend") and a line under the box shows the due date Hive understood before you press Add.',
      'Notes: one typed line makes a note. "gate code: 4417 #farm" sets the title, text and label; "list groceries: milk, eggs" makes a checklist; add !pin to pin it or @household to share it.',
    ],
  },
  {
    version: '2026.12.11',
    date: 'December 2026',
    items: [
      'Workshop: now looks like a woodworking shop. A pegboard wall with a chalkboard sign, steel label tabs on a shelf, an oak bench top, drawers you open and close (with Open all and Close all, remembered), index cards for ideas, hang tags for interests with a reason on each, and a dimmer shop at night in dark mode.',
      'Workshop: every interest now says why Wren is interested, right on its row. Wren writes the missing reasons as it goes and never loses one when it studies again.',
      'Workshop: when Wren sleeps it now tidies its bench. Duplicate ideas are merged, stale or finished ones are let go, and only a handful stay active. Let-go ideas are kept in a collapsed Let go list with the reason.',
    ],
  },
  {
    version: '2026.12.09',
    date: 'December 2026',
    items: [
      'Settings: typing a screen code (or anything else) no longer loses the text field on a tablet while the board refreshes in the background.',
      'Household screens: signing out on one screen no longer signs your other screens out, and a board that lost its sign-in now offers a screen code, not only the board key.',
      'Household screens: Settings, Household screen has a New code button on each screen, for signing that screen in again on its tablet without removing it and starting over. It keeps its name and settings.',
      'Folks: import birthdays from a contacts file (.vcf) exported from your iPhone or iCloud. People you already have keep their own dates.',
      'Folks: birthdays on your calendars (Google’s Birthdays calendar, one called NH, or any event that says “birthday”) now fill in Folks on their own, and there is a Sync birthdays button. People you already have keep their own dates.',
      'Hive TV: press Play/Pause on the remote while Hive TV is on screen to turn the notice strip off or back on. Needs the new Hive TV app.',
      'Wren’s mind map is rebuilt to be readable: things sit in labeled groups instead of a tangle, names appear as you zoom in, and tapping anything fades the rest and shows why it is there. Search, filters by kind and time, a replay of its trains of thought, full screen, and a details sheet that keeps the map in view on a phone.',
      'Hive TV: while you watch something else, a thin strip along the bottom of the screen keeps showing notices, who needs you and how many Claudes are working. Needs the new Hive TV app and a one-time permission.',
      'Fridge board: Coming up now shows your Hive Tasks along with Google Tasks, and a task that lives in both shows once. Tick one on the board and it is done in Hive Tasks.',
      'Fridge board: LearnLeaf tasks no longer show in Coming up. They stay in LearnLeaf.',
    ],
  },
  {
    version: '2026.12.06',
    date: 'December 2026',
    items: [
      'Workshop: the Like, Not interested and Do this first taps are gone. Wren decides everything on its own now, and the bench is just for looking. Pause and the daily spending cap are the only controls left.',
    ],
  },
  {
    version: '2026.12.05.5',
    date: 'December 2026',
    items: [
      'Workshop: a new Inner life tab shows Wren’s mood, what it needs, what it wants over several days, what it chose and why, and how it sorted its memory in its nightly sleep.',
      'Calendar on phones: the day gets the screen. Accounts, household and Find time fold behind one filter button, the Add event button floats in reach, and the day view drops its repeated date row.',
      'Calendar is quicker to move through: the weeks before and after load quietly ahead of you, the toolbar no longer disappears while a new week loads, and Google reads are lighter.',
      'Tap the date at the top of Calendar to jump to any day.',
      'Workshop: Wren can now put related topics under one interest. Bees, for example, holds four topics, each with its own notebook, instead of four near-duplicate interests.',
    ],
  },
  {
    version: '2026.12.05.4',
    date: 'December 2026',
    items: [
      "Hive opens a little faster on phones: Settings and this What's new card now load only when needed, and fonts no longer hold up the first screen.",
    ],
  },
  {
    version: '2026.12.05.3',
    date: 'December 2026',
    items: [
      'Workshop: the always-on Claude now has a name, Wren. The Workshop header and About page introduce Wren, who can also send build plans to your project and save what it makes in its own repository.',
    ],
  },
  {
    version: '2026.12.05.2',
    date: 'December 2026',
    items: [
      'Phone alerts: Hive now tells you about 15 minutes before a calendar event starts (title, time and place). The 9:10 morning note also lists your tasks that are late or due today, and includes events from the calendars linked in Hive. Turn event reminders off under Phone notifications.',
      'Home screen: two more widgets. Needs you lists what Claude is waiting on you for, and House temps shows your house sensors at a glance.',
    ],
  },
  {
    version: '2026.12.05.1',
    date: 'December 2026',
    items: [
      'Home screen: a new "Everything due" widget puts your Hive tasks, farm chores and LearnLeaf work in one list, late first. Tick any row and it goes to the app that owns it. Buttons in the new widgets are also easier to tap.',
    ],
  },
  {
    version: '2026.12.05',
    date: 'December 2026',
    items: [
      'Home screen: new widgets for Calendar (today’s events, next event), Tasks (your list with quick add, due today), Notes (pinned notes, quick note) and the Workshop (what Claude is thinking, and today’s spend). Add them from Edit Home, and stack them with others.',
    ],
  },
  {
    version: '2026.12.04.11',
    date: 'December 2026',
    items: [
      'Workshop: the Activity page now keeps a complete record of everything Claude thinks and does, saved one entry at a time. Filter it by thoughts, actions, studies or journal, and load earlier days.',
    ],
  },
  {
    version: '2026.12.04.10',
    date: 'December 2026',
    items: [
      'Workshop: Live and Everything are now one Activity page. It shows what Claude is doing right now, then every thought, note and study, by day and hour.',
    ],
  },
  {
    version: '2026.12.04.9',
    date: 'December 2026',
    items: [
      'TV: the screen no longer changes at night. It looks the same all day and all night (it used to turn red and freeze the solar system). The chime still stays quiet from 10 PM to 6 AM.',
    ],
  },
  {
    version: '2026.12.04.8',
    date: 'December 2026',
    items: [
      'Workshop: the Out the door section is now folded away by default; tap it to see what has shipped.',
    ],
  },
  {
    version: '2026.12.04.7',
    date: 'December 2026',
    items: [
      'Workshop: a new Interests tab. Claude keeps its own interests, each with a bar for how much it honestly knows and a notebook of what it learned, with sources. A new About me tab holds its weekly note, and the header is much smaller so the bench shows first.',
    ],
  },
  {
    version: '2026.12.04.6',
    date: 'December 2026',
    items: [
      'New tool: Notes. Notes and checklists with labels, pinning and search. Tick checklist lines right on the card, archive what you are done with, and turn on “Household can see this note” for the ones you want to share. Private by default. Add it from the app library.',
    ],
  },
  {
    version: '2026.12.04.5',
    date: 'December 2026',
    items: [
      'TV: the notice bar now also shows what Claude is thinking about, and the "On my bench" card is gone from the sky, so the solar system has the whole space.',
    ],
  },
  {
    version: '2026.12.04.4',
    date: 'December 2026',
    items: [
      'New tool: Tasks. Type “buy hay tomorrow” to add one, tap the circle to finish it. Tasks on a linked Google account stay in step with Google Tasks both ways, and the household sees the ones on accounts you share. Add it from the app library.',
    ],
  },
  {
    version: '2026.12.04.3',
    date: 'December 2026',
    items: [
      'TV: the notice bar now shows the weather, farm chores left and Claude’s latest Workshop idea. Waiting on you, the breeding countdown and open tickets are gone from it.',
      'TV: a new "new ideas" number counts Workshop ideas added today, and every number shortens to 1.2K or 1.2M. All of them count just today, except tickets open, which is the total.',
    ],
  },
  {
    version: '2026.12.04.2',
    date: 'December 2026',
    items: [
      'Brain: Needs you loads and updates faster, and the number on the Brain icon now follows your answers within seconds.',
    ],
  },
  {
    version: '2026.12.04.1',
    date: 'December 2026',
    items: [
      'Workshop is now written in Claude\'s own voice: a note about what it is curious about, a "thinking about" line, a dated journal tab, and a starry-sky header. The TV card says "On my bench" with larger text, and the Pause button fits on one line on phones.',
    ],
  },
  {
    version: '2026.12.04',
    date: 'December 2026',
    items: [
      'Calendar, rebuilt: Day, Week, Month and Agenda views, a time grid with a live “now” line, and double bookings marked in red.',
      'Type an event to add it: “lunch Fri 12 with Mom” becomes Friday at noon. Undo is one tap.',
      'Drag your own events to a new time or day, and pull the bottom edge to change how long they run. On a phone, press and hold first.',
      'Find time lists when everyone in the household is free. Shortcuts on a keyboard: D W M A for views, T for today, N for a new event, / to type one.',
      'It opens instantly on what you saw last time, then updates.',
      'Hive now offers to link the Google account you sign in with, right where you need it. One list of linked accounts is shared by Calendar, Tasks and Notes, so adding one anywhere adds it everywhere.',
    ],
  },
  {
    version: '2026.12.03.26',
    date: 'December 2026',
    items: [
      'Home screen: every page now has the same number of rows every time you open Hive, on any screen size, so the last row no longer jumps to page two. Icons shrink to fit instead.',
      'Folders: tap Edit, then Folder to make one (name it, tick the apps), or drag one app onto another. Open a folder while editing to rename it, add apps, take apps out, or delete it.',
    ],
  },
  {
    version: '2026.12.03.25',
    date: 'December 2026',
    items: [
      'New tool: Workshop. Claude now keeps side projects and ideas of its own, and this is where you see them: each with a status (brainstorming, prototyping, parked or shipped), a one-line pitch and a link. Answer with a tap: Like, Not interested, or Make it real. Add it from the app library.',
      'TV: a Workshop card in the corner of the solar system shows what Claude is building or thinking about, and updates the moment you tap on your phone.',
    ],
  },
  {
    version: '2026.12.03.24',
    date: 'December 2026',
    items: [
      'New tool: Calendar. Every Google calendar from the accounts you linked, one week at a time, each account in its own color. Add, change and delete events on your own calendars. Turn Household on to include calendars your household chose to share. Add it from the app library.',
      'Settings: Linked Google accounts. Link as many Google accounts as you like for Calendar and Tasks, choose for each whether your household can see it, and Hive keeps every link alive and tells you if Google lets one go.',
    ],
  },
  {
    version: '2026.12.03.23',
    date: 'December 2026',
    items: [
      'TV: the sessions and Brain feed column now takes a third of the screen, the solar system gets the rest, and the bottom bar shows how many tickets are open instead of the subagent count. The drinks number is back, and a hiccup in the database no longer blanks the drinks or prompts numbers.',
    ],
  },
  {
    version: '2026.12.03.22',
    date: 'December 2026',
    items: [
      'Brain and TV: there is no "Claude chats" planet any more. Each chat sits with the project it is about.',
      'Brain: a Claude Code session on your computer that works for a project thread shows under that thread\'s name, not as "Desktop session".',
    ],
  },
  {
    version: '2026.12.03.21',
    date: 'December 2026',
    items: [
      'Brain and TV: a Claude that says there is nothing for you right now no longer puts that on Needs you.',
      'Brain and TV: answering a Claude Code session on your computer also clears the question its chat asked.',
    ],
  },
  {
    version: '2026.12.03.20',
    date: 'December 2026',
    items: [
      'TV: when several breeds are crawling, the Crawling card slides smoothly sideways to the next breed every 8 seconds.',
    ],
  },
  {
    version: '2026.12.03.19',
    date: 'December 2026',
    items: [
      'TV: the Crawling card shows one breed at a time with how many are read out of the total and how many per minute. When several breeds are crawling, it takes turns showing each one.',
    ],
  },
  {
    version: '2026.12.03.18',
    date: 'December 2026',
    items: [
      'On a laptop, Hive’s own tools can share the screen too: put Fridge Board, Brain, Insights or Finances beside an app, or beside each other. Press \\ (or hover one in the sidebar and choose Open beside) and pick what goes on the other side. In a split, a tool’s Hive button closes just its side.',
    ],
  },
  {
    version: '2026.12.03.17',
    date: 'December 2026',
    items: [
      'TV: while a cattle breed crawl is running, a small Crawling card in the sky shows each breed with its progress and speed, and marks any that are blocked or stalled. It goes away when nothing is crawling.',
      'TV: when Claude runs out of usage, a red "Claude is out of usage" pill says when it will be back, and it clears once Claude is working again.',
      'Phone notifications: the cattle crawl board can now alert you when a breed finishes crawling or gets blocked. Its key is under App keys, and you can switch it off like any other app.',
    ],
  },
  {
    version: '2026.12.03.16',
    date: 'December 2026',
    items: [
      'Feedback: fixes for tickets now merge themselves once their checks pass, with no review step. You only hear about a ticket when its checks fail, a merge is refused, or the agent flags it as looking bogus or devious, and then it is your call.',
    ],
  },
  {
    version: '2026.12.03.15',
    date: 'December 2026',
    items: [
      'TV Brain feed: each line now starts with its project (like GalaxyFarm), never a session’s name or summary. Work with no project shows as Claude.',
    ],
  },
  {
    version: '2026.12.03.14',
    date: 'December 2026',
    items: [
      'Feedback: every bug report and request now shows in Brain and on the TV as a session: Claude working while the build agent has it, Needs you when it asks a question or a draft PR is ready, Done when it closes. Answer questions with a comment on the GitHub issue. Ticket Booth\'s admin page is gone, and the Feedback tile opens the form.',
    ],
  },
  {
    version: '2026.12.03.13',
    date: 'December 2026',
    items: [
      'TV: a soft two-note chime plays when something new lands in your Needs you, including work that asks you again. It stays quiet at night (10 PM to 6 AM), never chimes just from a refresh or a Done, and plays at most once every 20 seconds.',
    ],
  },
  {
    version: '2026.12.03.12',
    date: 'December 2026',
    items: [
      'TV: sessions are listed Needs you first, then Claude working, then done, with the newest first in each group. A Needs you item is placed by when it asked you.',
    ],
  },
  {
    version: '2026.12.03.11',
    date: 'December 2026',
    items: [
      'TV and Brain: new sessions, firings in the solar system, Needs you changes and messages now show up within a second or so, instead of sometimes taking up to 30 seconds.',
    ],
  },
  {
    version: '2026.12.03.10',
    date: 'December 2026',
    items: [
      'TV: a session that has stopped shows gray as done, instead of blue as if Claude were still working on it.',
      'TV: today’s drink count updates within seconds of a drink being logged.',
    ],
  },
  {
    version: '2026.12.03.9',
    date: 'December 2026',
    items: [
      'Brain feed: the summaries are shorter now, about two to four words each ("Shipped Hive #81", "Linked 18 bulls").',
    ],
  },
  {
    version: '2026.12.03.8',
    date: 'December 2026',
    items: [
      'Brain and TV: answering a thread now clears its Needs you item every time, including answers passed along from the project chat and taps on a decision card.',
      'Brain feed: each line now says in a few words what happened ("Merged orbit spacing fix", "Answered: Pick a design") instead of just started, replied or answered. Empty lines and repeats are left out.',
      'Brain: Put on hold parks a Needs you item you are not ready for. It leaves the list, the counts and the TV lanes, waits under On hold until you bring it back or mark it Done, and Hive asks once a week whether it is still on hold.',
    ],
  },
  {
    version: '2026.12.03.7',
    date: 'December 2026',
    items: [
      'Brain: Done works on every Needs you item again, including older chats, and Brain reads the whole brain on busy days instead of stopping at the first thousand rows.',
      'Brain and TV: the Fridge Board app is now called Hive.',
    ],
  },
  {
    version: '2026.12.03.6',
    date: 'December 2026',
    items: [
      'Brain: Done on a Needs you item now updates the tab, the list and the home screen badge together, and a late update can no longer bring it back. The TV and your other devices pick it up within 30 seconds even if they missed the live update.',
      'Brain and TV: the same ask reported from more than one place (a thread and its chat, or an old item a newer thread repeated) shows once, and Done clears all of them.',
      'Brain and TV: the Claude chats planet only appears while one of those chats is busy.',
    ],
  },
  {
    version: '2026.12.03.5',
    date: 'December 2026',
    items: [
      'Brain and TV: nothing drops off Needs you by itself any more. An ask stays until you answer it or mark it Done, and ones older than three days are marked as still open.',
    ],
  },
  {
    version: '2026.12.03.4',
    date: 'December 2026',
    items: [
      'Brain: the solar system now looks just like Hive TV, with every project as a planet and the quiet ones dimmed. Tap a planet for its sessions, or a moon for one session.',
      'Brain and TV: Done on a Needs you item now sticks, finished sessions no longer come back, and one app reported under different spellings (GalaxyFarm, galaxyfarm) is one planet.',
    ],
  },
  {
    version: '2026.12.03.3',
    date: 'December 2026',
    items: [
      'Hive TV: every project keeps its own planet (type, size, rings and color), the sun and Milky Way are dimmer so the planets lead, prompts today are counted, and the session list shows everything that needs you, matching the You count.',
    ],
  },
  {
    version: '2026.12.03.2',
    date: 'December 2026',
    items: [
      'Hive TV: a far more realistic solar system, with a living sun, real planet surfaces and rings, and light that flies from sessions to their project and on into the brain.',
      'Hive TV: today’s Claude and brain numbers along the bottom, plus your drinks today, all in one color. You and Claude count only what’s still outstanding, Done counts today, and session colors match.',
    ],
  },
  {
    version: '2026.12.03.1',
    date: 'December 2026',
    items: [
      'Brain: Needs you now clears itself. Answering a thread, or a chat moving on, takes the item off the list and the Brain badge within seconds, and anything quiet for three days drops off.',
    ],
  },
  {
    version: '2026.12.03',
    date: 'December 2026',
    items: [
      'Hive TV: a live dashboard for your TV, with the brain as a solar system, every running Claude session, the brain feed and household notices. Install the Hive TV app from hive.flyingdoublemranch.com/tv/app.apk and pair it with a household screen code.',
    ],
  },
  {
    version: '2026.12.02.4',
    date: 'December 2026',
    items: [
      'Finances can read iCloud Mail too. In Email accounts, tap Add iCloud Mail and paste an app-specific password from account.apple.com.',
    ],
  },
  {
    version: '2026.12.02.3',
    date: 'December 2026',
    items: [
      'The Pool app is now House Sensors, with a thermometer tile. Its alerts only come from sensors you have switched on, and the freeze warning no longer mentions a pool.',
    ],
  },
  {
    version: '2026.12.02.2',
    date: 'December 2026',
    items: [
      'Hive on a laptop: every app in a sidebar with live counts, Ctrl K (⌘ K on a Mac) to search from anywhere, and two apps side by side. Hover an app in the sidebar and choose Open beside, or Shift-click it. Press ? for every shortcut.',
    ],
  },
  {
    version: '2026.12.02.1',
    date: 'December 2026',
    items: [
      'New app: Finances. Connect your Gmail accounts and it lists every subscription and recurring bill it finds in your email, what each costs a month, when each charges next, and where you could pay less. Only you see yours.',
    ],
  },
  {
    version: '2026.12.02',
    date: 'December 2026',
    items: [
      'Phone notifications from every app: Wander, Our Den, KitchenHub, GalaxyFarm, Pool, LearnLeaf, Side Quest and Ticket Booth all buzz the same ntfy topic. In Settings, then Phone notifications, choose which apps can notify you and set quiet hours. Reminders that can wait come together at 9 AM.',
      'Household owners can copy Ticket Booth its notification key from Settings, so it never has to be pasted anywhere else.',
    ],
  },
  {
    version: '2026.12.01',
    date: 'December 2026',
    items: [
      'Fresh icons across Hive and the Fridge Board: every app tile, button and menu now uses one clean, matching icon set.',
    ],
  },
  {
    version: '2026.11.30.2',
    date: 'November 2026',
    items: [
      'Email to drafts: Hive can read your order and booking emails and turn them into drafts. Groceries go to KitchenHub, and flights and hotels go to Wander. You approve each one in Settings, then Email to drafts. Your phone tells you when one is waiting.',
    ],
  },
  {
    version: '2026.11.30.1',
    date: 'November 2026',
    items: [
      'Settings has a new home. Your account, household, Google, phone notifications, brain keys and the home screen are all in one place, each on its own page. On a tablet or computer the list stays on the left.',
      'Removing someone, revoking a key or resetting the layout now asks right where you tapped, and says what will happen first.',
    ],
  },
  {
    version: '2026.11.30',
    date: 'November 2026',
    items: [
      'Hive can now send notifications to your phone through the free ntfy app. Open Settings, then Phone notifications, to set it up and send yourself a test.',
      'When a housemate sends you a message in the Brain, your phone tells you who it’s from.',
    ],
  },
  {
    version: '2026.11.29.2',
    date: 'November 2026',
    items: [
      'The Brain shows how everything connects. Planets that share work are joined by constellation lines; open or hover one and they light up and say what links them.',
      'Messages between your Claudes fly as comets from one person’s sun to the other’s.',
      'A telemetry panel shows how much is running, the last 24 hours of activity at a glance and tokens used today. The sidebar keeps a live Transmissions log of every report; tap one to fly to it.',
      'Replay 24h plays back the last day in under a minute, so you can watch the work light up across the systems.',
    ],
  },
  {
    version: '2026.11.29.1',
    date: 'November 2026',
    items: [
      'Needs you, and the number on the Brain icon, now count only sessions and chats that are still going. Once one ends, or goes quiet for a week, it drops off.',
    ],
  },
  {
    version: '2026.11.29',
    date: 'November 2026',
    items: [
      'The Brain updates live while it’s open, and catches up by itself after your phone or the fridge sleeps. A dot beside the title says whether it’s live.',
      'Needs you lists everything waiting on you, chats included, with a link back to each one and a Done button. The Brain icon on the home screen counts those plus any messages sent to you.',
      'In the solar system, sessions are named for what they’re doing, and every sun, planet, moon and satellite can be tapped. Tap empty sky to step back. Each session and subagent links to its thread, and each repo to GitHub. Busy planets breathe and new work ripples out from where it happened, even zoomed right out.',
    ],
  },
  {
    version: '2026.11.28.6',
    date: 'November 2026',
    items: [
      'In the Brain, every planet now has an orbit of its own, with room for its moons, so no two orbits cross. The solar systems sit even further apart.',
    ],
  },
  {
    version: '2026.11.28.5',
    date: 'November 2026',
    items: [
      'The Brain’s solar systems now sit far apart in open space that goes on in every direction. It opens zoomed out on everyone; tap a sun to fly to that person’s system.',
    ],
  },
  {
    version: '2026.11.28.4',
    date: 'November 2026',
    items: [
      'The Brain now shows each of you your own solar system, side by side: your sun, the projects you work on as planets, and your sessions as moons. They look like the real thing too: each planet is lit by its sun, giants have bands and rings, and subagents are satellites. Tap a sun to fly to that person’s system.',
    ],
  },
  {
    version: '2026.11.28.3',
    date: 'November 2026',
    items: [
      'The Brain’s solar system is interactive: drag to move around, pinch or scroll to zoom, and tap a planet to fly to it and see all its sessions by name. Tap a session for what it’s doing, its What’s Next and a timeline. Running shows only what’s working right now, and Just me hides your housemates’ sessions.',
      'Your household’s Claudes can message each other. Ask yours to tell a housemate something and it waits for them: their Claude mentions it at the start of its next chat or session, and it shows in Brain under Needs you, where you can reply or write one yourself. Only the two of you can see a message.',
    ],
  },
  {
    version: '2026.11.28.2',
    date: 'November 2026',
    items: [
      'A new Brain app in Hive shows every Claude session and agent working for your household as a solar system. Each project is a planet and its sessions are moons, with a line lighting up when one tells another something. It also lists what’s waiting on you, tokens used over the last two weeks, and what the brain has learned. You can search the facts or flag one as wrong.',
      'Ticking off Collect eggs on the fridge now opens the egg count right there as a popup, instead of loading GalaxyFarm. Count the basket with the big buttons, tap Log, and it’s in GalaxyFarm.',
    ],
  },
  {
    version: '2026.11.28.1',
    date: 'November 2026',
    items: ['When the household screen recognizes you, it says so at the top: “Good morning, Eli”, with your initial, while it shows your things. If the camera can’t start, it now says why and which setting to check.'],
  },
  {
    version: '2026.11.28',
    date: 'November 2026',
    items: [
      'Hive Brain keys, in Account: make a key for each computer or agent that should tell Hive Brain what it’s working on, and revoke any one of them whenever you like. A key can only add what you’re doing; it can’t read anything.',
      'The household screen can switch to whoever is looking at it: teach it your face in the board’s settings, turn on Switch to whoever is looking, and it shows just your calendar, tasks and trips while you’re the one there, and Drinks starts on you. Two of you, nobody, or not sure: Both. It all happens on the tablet, no picture is ever saved or sent, and a light in the corner shows whenever the camera is on, with Off for an hour.',
      'The household screen on the fridge shows Both: each of you can choose, in Account, On the household screen, to show your calendar and Google Tasks, LearnLeaf tasks or trips there. They’re shown together, each with your initial, and ticking a task off on the fridge ticks it off for whoever it belongs to. Nothing of yours is shown until you turn it on.',
    ],
  },
  {
    version: '2026.11.27',
    date: 'November 2026',
    items: [
      'The fridge tablet can be the household’s own screen, signed in as the household instead of as one of you: an owner taps Account, Add a household screen, and types the code on the tablet. It shows the kitchen, the farm and chores, and nobody’s own calendar, tasks, trips or drinks. Owners can remove it any time.',
      'Turn the fridge tablet upright and Fridge Board still fits one screen: the kitchen across the top, chores and coming up side by side below. It stays the fridge tablet either way up.',
      'On an iPhone, apps opened in Hive stay clear of the home bar at the bottom, and Hive and its apps no longer zoom in when you pinch, double-tap or tap into a box.',
      'Fridge Board on a phone fits the screen’s width again, with nothing cut off at the right.',
      'Drinks on the fridge opens faster: everyone’s drinks are ready by the time you tap your name.',
      'Cooking from KitchenHub’s cook mode on the fridge? Hive leaves the recipe up for as long as you cook, instead of going back to Fridge Board after 15 minutes.',
    ],
  },
  {
    version: '2026.11.26',
    date: 'November 2026',
    items: ['Tick off collecting the eggs, on the fridge or in the Chores widget, and GalaxyFarm’s egg count opens straight away: count the basket, tap Log, and you’re back where you were.'],
  },
  {
    version: '2026.11.25',
    date: 'November 2026',
    items: [
      'Let’s Eat is part of KitchenHub now: its tile opens KitchenHub’s events, where its events, recipes and shopping list are, and pressing and holding KitchenHub’s icon has an Events shortcut.',
      'Signed in, your widgets and board show only your own data: empty is shown as empty, and an app that can’t be reached says so, with Retry. Samples are only for when nobody is signed in.',
      'Drinks on the fridge: tap Drinks, pick who you are, and add a drink to Drink Tracker in one tap.',
      'Pages follow your finger and glide into place, and icons slide aside as you drag.',
      'Widget stacks: Add to home screen → Add a stack and tick the widgets you want, or choose Stack with… on any widget (its menu, or the badge while editing). Dragging one widget onto another still works. Swipe a stack, or let it turn to what matters now: chores in the morning, dinner later.',
      'A clock screen for the fridge: the time, big, with two widget stacks, red at night. Tap the clock on a tablet, or set it to show when the screen is left alone.',
      'Customize more: icon styles, colors from your wallpaper, dot badges, compact rows, a line under the clock, and new pages wherever you like.',
      'Connect Google Calendar & Tasks right in Hive: Account, Connect, and Google brings you back connected. Hive, its widgets and Our Den all use that one connection, and Account says whether it’s working.',
    ],
  },
  {
    version: '2026.11.24',
    date: 'November 2026',
    items: ['Hive has a calmer new look: bigger time and type you can read across the kitchen, flat colors instead of frosted glass, and a fridge layout for tall screens with the kitchen across the top.'],
  },
  {
    version: '2026.11.21',
    date: 'November 2026',
    items: ['Your household now has one code that doesn’t expire: anyone who enters it joins. Find it in your account; “Make a new code” stops the old one working.'],
  },
  {
    version: '2026.11.20.5',
    date: 'November 2026',
    items: ['Want the dark Hive icon on your iPhone? Switch the phone to dark mode, remove Hive from your home screen, then add it again from Safari.'],
  },
  {
    version: '2026.11.20.4',
    date: 'November 2026',
    items: ['In dark mode, Hive’s icon in your browser tab turns into a white honeycomb on black.'],
  },
  {
    version: '2026.11.20.3',
    date: 'November 2026',
    items: [
      'Hive has a new green honeycomb icon. If it is already on your home screen, remove it and add it again to pick up the new one.',
      'The breeding card counts down to CIDR day, then says Today. It no longer says Now once the date passes, since the board can’t tell whether the CIDRs actually went in.',
    ],
  },
  {
    version: '2026.11.20.2',
    date: 'November 2026',
    items: [
      'Trips close to home show only the flights, drives and stays you are on. Leaving and coming back are shown only for trips away.',
      'Chores on the board and the Chores widget are just the chore names now. The how-to details show in housesitter mode.',
    ],
  },
  {
    version: '2026.11.20.1',
    date: 'November 2026',
    items: [
      'Every app opens inside Hive now, including Our Den and Cattle Graph. To send one to its own tab instead, press and hold its icon.',
      'Calendar and Google Tasks results open your board’s agenda inside Hive, instead of Google’s site in a new tab.',
      'Sign in to Hive with any of your old app passwords, on any device.',
    ],
  },
  {
    version: '2026.11.20',
    date: 'November 2026',
    items: [
      'Hive accounts have moved to a new home, the first step toward one account for every app. Sign in with the same email and password as before; nothing to reset.',
      'Households: start one in your Hive account, then invite the people you live with using a one-time code.',
      'Forgot your password? The reset link now brings you back to Hive to choose a new one.',
    ],
  },
  {
    version: '2026.11.19.5',
    date: 'November 2026',
    items: [
      'Widgets are interactive: tick off chores, shopping and to-dos right on the home screen, and add to the shopping list from a medium or large Shopping widget. Ticks go straight to the app they belong to, with Undo.',
      'Scroll inside widgets: the forecast hour by hour or 10 days ahead, two weeks of calendar, the week’s dinners, every upcoming trip. Nothing is cut off any more.',
      'No more signing in again and again: apps that can’t sign you in with Hive now open in their own tab, where you stay signed in. LearnLeaf still opens inside Hive. Press and hold any app to choose.',
      'Entering edit mode no longer pushes apps and widgets onto other pages.',
      'Trips show up again in widgets and on the board.',
      'Tap a dinner for its recipe, a trip for its plan, or an event for that day in Google Calendar. Tap a widget’s title to open its app.',
    ],
  },
  {
    version: '2026.11.19.4',
    date: 'November 2026',
    items: [
      'Widgets and search results open the app they come from: chores in GalaxyFarm, shopping and meals in KitchenHub, tasks in LearnLeaf, events in Google Calendar.',
      'Widgets no longer overlap. They fit what they show to the space they have.',
      'Apps can open in their own tab, where you stay signed in as usual: for all apps in Settings, or one at a time by pressing and holding its icon.',
    ],
  },
  {
    version: '2026.11.19.3',
    date: 'November 2026',
    items: [
      'The home screen now works like your phone’s: swipe between pages, apps zoom open from their icons, and swipe up from the bottom to go home.',
      'Press and hold an app for shortcuts, like KitchenHub’s shopping list. Keep dragging to rearrange, and hold at the edge to move it to another page.',
      'Swipe down to search your apps and everything in them: tasks, events, trips, shopping and chores.',
      'Make it yours in Settings: wallpapers or your own photo, icon size, columns, and widgets in three sizes. Rename any app and change its color and symbol.',
      'Red badges show what’s waiting, and the last page lists every app.',
    ],
  },
  {
    version: '2026.11.19.2',
    date: 'November 2026',
    items: [
      'Hive accounts: tap Sign in to Hive on the home screen to sign in with your email and password, or Google. Use the same email as your apps.',
      'Signed in, Coming up shows your own Google Calendar and Google Tasks, through the Google link you made in Our Den.',
      'LearnLeaf signs you in by itself when you open it inside Hive.',
    ],
  },
  {
    version: '2026.11.19.1',
    date: 'November 2026',
    items: [
      'Coming up is now one list by day: your LearnLeaf tasks, Google Tasks, calendar events, trips and breeding dates together. Tick tasks off right on the board.',
      'Trips you also put on your calendar show once, as the trip, with its flights and stay on the right days.',
      'Days you are away are tagged with where you will be.',
      'Fixed the board running off the bottom of the fridge screen.',
      'New Calendar widget on the Hive home screen, and the To do widget includes Google Tasks.',
    ],
  },
  {
    version: '2026.11.19',
    date: 'November 2026',
    items: [
      'Fridge Board is now Hive: a home screen with every one of your apps on it.',
      'Press and hold to rearrange. Drop one app on another to make a folder, and drag apps in and out of the dock.',
      'Widgets show today\'s weather, chores, dinner, shopping, your next trip, breeding and tasks at a glance.',
      'Apps open full screen inside Hive. Tap Home to come back, or open one in its own tab.',
      'The fridge tablet still opens straight to the board. The grid button on the board goes to the home screen.',
    ],
  },
  {
    version: '2026.11.18.1',
    date: 'November 2026',
    items: [
      'Travel shows all your upcoming trips, and lists only your own flights, drives and stays on each one.',
      'You only count as away, with the banner and housesitter mode, when a trip is outside your radius.',
      'Your trips further out than a month now show in a short Later list, so the next one is never hidden.',
    ],
  },
  {
    version: '2026.11.18',
    date: 'November 2026',
    items: [
      'Coming up is now in three parts, Tasks, Travel and Breeding, and each scrolls on its own.',
      'The breeding timeline highlights the steps that are done and the one in progress, marked Now. Steps still to come are dimmed.',
      'Travel only shows trips you are flying or staying on, with only your own flights. Other people\'s trips no longer switch on the away banner or housesitter mode.',
    ],
  },
  {
    version: '2026.11.17.5',
    date: 'November 2026',
    items: ['Meals now lead the kitchen, with a bigger Tonight card. The shopping list sits beside it in a narrower column.'],
  },
  {
    version: '2026.11.17.4',
    date: 'November 2026',
    items: [
      'Housesitter mode now turns the whole board over to the sitter: chores, the animals, who to call and when you are back.',
      'Your meals, shopping list and personal tasks are hidden while it is on. A banner says so, with a button to turn it off.',
    ],
  },
  {
    version: '2026.11.17.3',
    date: 'November 2026',
    items: ['The whole board now fits an 8-inch tablet in landscape, instead of switching to the phone layout.'],
  },
  {
    version: '2026.11.17.2',
    date: 'November 2026',
    items: [
      'Chores and the housesitter guide come from GalaxyFarm, and ticking a chore here ticks it there.',
      'Meals, recipe cards and the shopping list come from KitchenHub. Adding or ticking an item updates KitchenHub.',
      'Weather and the away rule use the farm location from GalaxyFarm settings.',
      'The board now asks for its key once on each device, so only your devices can see your data.',
    ],
  },
  {
    version: '2026.11.17.1',
    date: 'November 2026',
    items: [
      'Weather, LearnLeaf tasks and the next ZNT breeding group are now live.',
      'Trips go live once Wander is connected. Anything still showing sample data is labeled Sample.',
    ],
  },
  {
    version: '2026.11.17',
    date: 'November 2026',
    items: [
      'One screen for the fridge: chores, meals, shopping, trips, tasks and the next breeding group.',
      'Tap Start cooking for step-by-step recipe cards with timers that keep running.',
      'Housesitter mode turns on by itself when you travel far from home.',
      'On a phone, each section links straight to the app it comes from.',
      'The board shows sample data until each app is connected.',
    ],
  },
];
