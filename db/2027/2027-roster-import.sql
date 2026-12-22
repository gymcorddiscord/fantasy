-- =============================================================
-- Gymcord Fantasy - 2027 rosters (1909 gymnasts, 85 teams incl. Uncommitted) + logos
-- Source: community "2027 roster.xlsx" (Gymnasts tab, last updated 12/19/26).
-- Defunct programs (Fisk, Iowa State) are left out and their gymnasts marked inactive.
-- Generated 2026-12-20 by scripts/build_2027_rosters.py.
-- Run AFTER 2027-season-setup.sql. Re-runnable.
-- =============================================================
begin;

do $$
declare missing text;
begin
    select string_agg(t, ', ' order by t) into missing
    from unnest(array['Air Force', 'Alabama', 'Alaska', 'Arizona', 'Arizona State', 'Arkansas', 'Auburn', 'BYU', 'Ball State', 'Boise State', 'Bowling Green', 'Bridgeport', 'Brockport', 'Brown', 'California', 'Centenary', 'Central Michigan', 'Clemson', 'Cornell', 'Cortland', 'Denver', 'Eastern Michigan', 'Florida', 'George Washington', 'Georgia', 'Greenville', 'Gustavus Adolphus', 'Hamline', 'Illinois', 'Illinois State', 'Iowa', 'Ithaca', 'Kent State', 'Kentucky', 'LSU', 'Long Island', 'Maryland', 'Michigan', 'Michigan State', 'Minnesota', 'Missouri', 'NC State', 'Nebraska', 'New Hampshire', 'North Carolina', 'Northern Illinois', 'Ohio State', 'Oklahoma', 'Oregon State', 'Penn', 'Penn State', 'Pittsburgh', 'Rhode Island College', 'Rutgers', 'SCSU', 'SEMO', 'Sacramento State', 'San Jose State', 'Simpson College', 'Southern Utah', 'Springfield', 'Stanford', 'Temple', 'Texas Woman''s', 'Towson', 'UC Davis', 'UCLA', 'UW-Eau Claire', 'UW-La Crosse', 'UW-Oshkosh', 'UW-Stout', 'UW-Whitewater', 'Uncommitted', 'Ursinus', 'Utah', 'Utah State', 'Utica', 'Washington', 'West Chester', 'West Virginia', 'Western Michigan', 'Wilberforce', 'William & Mary', 'Winona State', 'Yale']::text[]) t
    where public.resolve_ncaa_team(t) is null;
    if missing is not null then
        raise exception 'Teams not found in ncaa_teams: %', missing;
    end if;
end $$;

update public.ncaa_teams t set logo_url = v.logo_url
from (values
    ('Air Force', 'logos/air-force.png'),
    ('Alabama', 'logos/alabama.png'),
    ('Alaska', 'logos/alaska.png'),
    ('Arizona', 'logos/arizona.png'),
    ('Arizona State', 'logos/arizona-state.png'),
    ('Arkansas', 'logos/arkansas.png'),
    ('Auburn', 'logos/auburn.png'),
    ('BYU', 'logos/byu.png'),
    ('Ball State', 'logos/ball-state.png'),
    ('Boise State', 'logos/boise-state.png'),
    ('Bowling Green', 'logos/bowling-green.png'),
    ('Bridgeport', 'logos/bridgeport.png'),
    ('Brockport', 'logos/brockport.png'),
    ('Brown', 'logos/brown.png'),
    ('California', 'logos/california.png'),
    ('Centenary', 'logos/centenary.png'),
    ('Central Michigan', 'logos/central-michigan.png'),
    ('Clemson', 'logos/clemson.png'),
    ('Cornell', 'logos/cornell.png'),
    ('Cortland', 'logos/cortland.png'),
    ('Denver', 'logos/denver.png'),
    ('Eastern Michigan', 'logos/eastern-michigan.png'),
    ('Florida', 'logos/florida.png'),
    ('George Washington', 'logos/george-washington.png'),
    ('Georgia', 'logos/georgia.png'),
    ('Greenville', 'logos/greenville.png'),
    ('Gustavus Adolphus', 'logos/gustavus-adolphus.png'),
    ('Hamline', 'logos/hamline.png'),
    ('Illinois', 'logos/illinois.png'),
    ('Illinois State', 'logos/illinois-state.png'),
    ('Iowa', 'logos/iowa.png'),
    ('Ithaca', 'logos/ithaca.png'),
    ('Kent State', 'logos/kent-state.png'),
    ('Kentucky', 'logos/kentucky.png'),
    ('LSU', 'logos/lsu.png'),
    ('Long Island', 'logos/liu.png'),
    ('Maryland', 'logos/maryland.png'),
    ('Michigan', 'logos/michigan.png'),
    ('Michigan State', 'logos/michigan-state.png'),
    ('Minnesota', 'logos/minnesota.png'),
    ('Missouri', 'logos/missouri.png'),
    ('NC State', 'logos/n-c-state.png'),
    ('Nebraska', 'logos/nebraska.png'),
    ('New Hampshire', 'logos/new-hampshire.png'),
    ('North Carolina', 'logos/north-carolina.png'),
    ('Northern Illinois', 'logos/northern-illinois.png'),
    ('Ohio State', 'logos/ohio-state.png'),
    ('Oklahoma', 'logos/oklahoma.png'),
    ('Oregon State', 'logos/oregon-state.png'),
    ('Penn', 'logos/penn.png'),
    ('Penn State', 'logos/penn-state.png'),
    ('Pittsburgh', 'logos/pittsburgh.png'),
    ('Rhode Island College', 'logos/rhode-island-college.png'),
    ('Rutgers', 'logos/rutgers.png'),
    ('SCSU', 'logos/southern-connecticut.png'),
    ('SEMO', 'logos/semo.png'),
    ('Sacramento State', 'logos/sacramento-state.png'),
    ('San Jose State', 'logos/san-jose-state.png'),
    ('Simpson College', 'logos/simpson.png'),
    ('Southern Utah', 'logos/southern-utah.png'),
    ('Springfield', 'logos/springfield.png'),
    ('Stanford', 'logos/stanford.png'),
    ('Temple', 'logos/temple.png'),
    ('Texas Woman''s', 'logos/texas-woman-s.png'),
    ('Towson', 'logos/towson.png'),
    ('UC Davis', 'logos/uc-davis.png'),
    ('UCLA', 'logos/ucla.png'),
    ('UW-Eau Claire', 'logos/uw-eau-claire.png'),
    ('UW-La Crosse', 'logos/uw-la-crosse.png'),
    ('UW-Oshkosh', 'logos/uw-oshkosh.png'),
    ('UW-Stout', 'logos/uw-stout.png'),
    ('UW-Whitewater', 'logos/uw-whitewater.png'),
    ('Ursinus', 'logos/ursinus.png'),
    ('Utah', 'logos/utah.png'),
    ('Utah State', 'logos/utah-state.png'),
    ('Utica', 'logos/utica.png'),
    ('Washington', 'logos/washington.png'),
    ('West Chester', 'logos/west-chester.png'),
    ('West Virginia', 'logos/west-virginia.png'),
    ('Western Michigan', 'logos/western-michigan.png'),
    ('Wilberforce', 'logos/wilberforce.png'),
    ('William & Mary', 'logos/william-and-mary.png'),
    ('Winona State', 'logos/winona-state.png'),
    ('Yale', 'logos/yale.png')
) as v(short_name, logo_url)
where t.id = public.resolve_ncaa_team(v.short_name);

update public.gymnasts set active = false
where ncaa_team_id in (select id from public.ncaa_teams where short_name in ('Fisk', 'Iowa State'));

delete from public.roster_import_staging where season_year = 2027;
insert into public.roster_import_staging (season_year, team, full_name, first_name, last_name, class_year, former_name, note)
select 2027, c[1], c[2], c[3], c[4], nullif(c[5], ''), nullif(c[6], ''), nullif(c[7], '')
from unnest(string_to_array($roster$Air Force	Chelsea Boyer	Chelsea	Boyer	SR		
Air Force	Rosa Juarez Baez	Rosa	Juarez Baez	SR		
Air Force	Olivia Raife	Olivia	Raife	SR		
Air Force	Maggie Slife	Maggie	Slife	SR		
Air Force	Clara Wallace	Clara	Wallace	SR		
Air Force	Anna Bacott	Anna	Bacott	JR		
Air Force	Alyssa Bigler	Alyssa	Bigler	JR		
Air Force	Isabella Hoskins	Isabella	Hoskins	JR		
Air Force	Elizabeth Lassila	Elizabeth	Lassila	JR		
Air Force	Allie Misenheimer	Allie	Misenheimer	JR		
Air Force	Patience Miyashiro	Patience	Miyashiro	JR		
Air Force	Nhi Nguyen	Nhi	Nguyen	JR		
Air Force	Emma Lehan	Emma	Lehan	SO		
Air Force	Erin McDermott	Erin	McDermott	SO		
Air Force	Dylan Shields	Dylan	Shields	SO		
Air Force	Caroline Walker	Caroline	Walker	SO		
Air Force	Faith Brueck	Faith	Brueck	FR		
Air Force	Youyou Ding	Youyou	Ding	FR		
Air Force	Kinsley Duncan	Kinsley	Duncan	FR		
Air Force	Penelope Lee	Penelope	Lee	FR		
Air Force	Shae Magley	Shae	Magley	FR		
Air Force	Nalani Mendez	Nalani	Mendez	FR		
Air Force	Reagan Mesina	Reagan	Mesina	FR		
Air Force	Abigail Munufie	Abigail	Munufie	FR		
Air Force	Kendall Simon	Kendall	Simon	FR		
Alabama	Chloe LaCoursiere	Chloe	LaCoursiere	SR		
Alabama	Gabby Ladanyi	Gabby	Ladanyi	SR		
Alabama	Jamison Sears	Jamison	Sears	SR		
Alabama	Love Birt	Love	Birt	JR		
Alabama	Ryan Fuller	Ryan	Fuller	JR		
Alabama	Kylee Kvamme	Kylee	Kvamme	JR		
Alabama	Paityn Walker	Paityn	Walker	JR		
Alabama	Jasmine Cawley	Jasmine	Cawley	SO		
Alabama	Noella Marshall	Noella	Marshall	SO		
Alabama	McKenzie Matters	McKenzie	Matters	SO		
Alabama	Azaraya Ra-Akbar	Azaraya	Ra-Akbar	SO		
Alabama	Mady Boyd	Mady	Boyd	FR		
Alabama	Kennedy Cochran	Kennedy	Cochran	FR		
Alabama	Leigh Anne Elliott	Leigh Anne	Elliott	FR		
Alabama	Liza Grebenkova	Liza	Grebenkova	FR		
Alabama	Ella Sloane Griffin	Ella Sloane	Griffin	FR		
Alabama	Kate LaCoursiere	Kate	LaCoursiere	FR		
Alabama	Ella Kate Parker	Ella Kate	Parker	FR		
Alabama	Addie Sarisky	Addie	Sarisky	FR		
Alabama	Avery Schlichting	Avery	Schlichting	FR		
Alaska	Jada Niles	Jada	Niles	5TH		
Alaska	Jamilia Duffus	Jamilia	Duffus	SR		
Alaska	Claudia Lessig	Claudia	Lessig	SR		
Alaska	María José Prieto	María José	Prieto	SR		
Alaska	Avery Tillmanns	Avery	Tillmanns	SR		
Alaska	Maribelle Albert	Maribelle	Albert	JR		
Alaska	Hannah Boyd	Hannah	Boyd	JR		
Alaska	Jordan Grindol	Jordan	Grindol	JR		
Alaska	Kacey Pratley	Kacey	Pratley	JR		
Alaska	Aiyana Thomas	Aiyana	Thomas	JR		
Alaska	Verena Wong	Verena	Wong	JR		
Alaska	Kyli Cole	Kyli	Cole	SO		
Alaska	Alexandra Karkowski	Alexandra	Karkowski	SO		
Alaska	Becca Mitchell	Becca	Mitchell	SO		
Alaska	Tessa Richardson	Tessa	Richardson	SO		
Alaska	Hannah Rojo	Hannah	Rojo	SO		
Alaska	Callee Botts	Callee	Botts	FR		
Alaska	Georgina Gibson	Georgina	Gibson	FR		
Alaska	Elena Markley	Elena	Markley	FR		
Alaska	Giorgia Wilson	Giorgia	Wilson	FR		
Arizona	Sophie Derr	Sophie	Derr	SR		
Arizona	Ainsley Greever	Ainsley	Greever	SR		
Arizona	Abigayle Martin	Abigayle	Martin	SR		
Arizona	McCall McMullen	McCall	McMullen	SR		
Arizona	Tirzah Wise	Tirzah	Wise	SR		
Arizona	Aubrey Krohnfeldt	Aubrey	Krohnfeldt	JR		
Arizona	Karleigh Reutzel	Karleigh	Reutzel	JR		
Arizona	Sadie Smith	Sadie	Smith	JR		
Arizona	Elle Bragga	Elle	Bragga	SO		
Arizona	Riley Carman	Riley	Carman	SO		
Arizona	Lacey Gardner	Lacey	Gardner	SO		
Arizona	Delaney Mead	Delaney	Mead	SO		
Arizona	Hillary Puleo	Hillary	Puleo	SO		
Arizona	Lily Tisdale	Lily	Tisdale	SO		
Arizona	Abygail MacKinney	Abygail	MacKinney	FR		
Arizona	Avery McKay	Avery	McKay	FR		
Arizona	Camryn Pennucci	Camryn	Pennucci	FR		
Arizona	Olivia Sawyer	Olivia	Sawyer	FR		
Arizona	JJ Schibel	JJ	Schibel	FR		
Arizona	Avery Tarico	Avery	Tarico	FR		
Arizona State	Halle Gregoire	Halle	Gregoire	SR		
Arizona State	Reese Grolla	Reese	Grolla	SR		
Arizona State	Lauren Little	Lauren	Little	SR		
Arizona State	Lilia Purler	Lilia	Purler	SR		
Arizona State	Halle Braaflat	Halle	Braaflat	JR		
Arizona State	Nina Laurito	Nina	Laurito	JR		
Arizona State	Jenna Timmons	Jenna	Timmons	JR		
Arizona State	Julianna Weeks	Julianna	Weeks	JR		
Arizona State	Merideth Brandt	Merideth	Brandt	SO		
Arizona State	Kylee Bromley	Kylee	Bromley	SO		
Arizona State	Safia El Mammann	Safia	El Mammann	SO		
Arizona State	Delanie Kelly	Delanie	Kelly	SO		
Arizona State	Kaydence Lockhart	Kaydence	Lockhart	SO		
Arizona State	Adele Ossi	Adele	Ossi	SO		
Arizona State	Jessica Rosenberg	Jessica	Rosenberg	SO		
Arizona State	Robyn Wilson	Robyn	Wilson	SO		
Arizona State	Liberty Andrews	Liberty	Andrews	FR		
Arizona State	Brynley Hall	Brynley	Hall	FR		
Arizona State	Avery Schwarz	Avery	Schwarz	FR		
Arizona State	Adelle Speck	Adelle	Speck	FR		
Arkansas	Kaia Bochow	Kaia	Bochow	5TH		
Arkansas	Lauren Williams	Lauren	Williams	5TH		
Arkansas	Noelle Adams	Noelle	Adams	SR		
Arkansas	Hailey Klein	Hailey	Klein	SR		
Arkansas	Nyla Morabito	Nyla	Morabito	SR		
Arkansas	Priscilla Park	Priscilla	Park	SR		
Arkansas	Emma Slevin	Emma	Slevin	SR		
Arkansas	Madison Gustitus	Madison	Gustitus	JR		
Arkansas	Bradley Burton	Bradley	Burton	SO		
Arkansas	Avalon Campbell	Avalon	Campbell	SO		
Arkansas	Allison Cucci	Allison	Cucci	SO		
Arkansas	Riley Jandorf	Riley	Jandorf	SO		
Arkansas	Avery King	Avery	King	SO		
Arkansas	Simone Brown	Simone	Brown	FR		
Arkansas	Giselle Guenther	Giselle	Guenther	FR		
Arkansas	Victoria Hess	Victoria	Hess	FR		
Arkansas	Finley Scott	Finley	Scott	FR		
Arkansas	Sabrina Visconti	Sabrina	Visconti	FR		
Auburn	Kaylee Bluffstone	Kaylee	Bluffstone	SR		
Auburn	Emma Grace Boyd	Emma Grace	Boyd	SR		
Auburn	Olivia Greaves	Olivia	Greaves	SR		
Auburn	Sophia Greaves	Sophia	Greaves	SR		
Auburn	Julianne Huff	Julianne	Huff	SR		
Auburn	Olivia Kennedy	Olivia	Kennedy	SR		
Auburn	Emma Wehry	Emma	Wehry	SR		
Auburn	Jersie Woolsey	Jersie	Woolsey	SR		
Auburn	Paige Zancan	Paige	Zancan	SR		
Auburn	Olivia Ahern	Olivia	Ahern	JR		
Auburn	Bryn Bartman	Bryn	Bartman	JR		
Auburn	Sophia Bell	Sophia	Bell	JR		
Auburn	Katelyn Jong	Katelyn	Jong	JR		
Auburn	Lauren Hollifield	Lauren	Hollifield	JR		
Auburn	Marissa Neal	Marissa	Neal	JR		
Auburn	Charlotte Booth	Charlotte	Booth	SO		
Auburn	Molly Brinkman	Molly	Brinkman	SO		
Auburn	Mia Leverton	Mia	Leverton	SO		
Auburn	Rebekah Smith	Rebekah	Smith	SO		
Auburn	Brynn Torry	Brynn	Torry	SO		
Auburn	Adela Balcová	Adela	Balcová	FR		
Auburn	Lily Power	Lily	Power	FR		
Ball State	Lindsay Fuller	Lindsay	Fuller	SR		
Ball State	Lindsay Girard	Lindsay	Girard	SR		
Ball State	Delaney McMahon	Delaney	McMahon	SR		
Ball State	Ava Molina	Ava	Molina	SR		
Ball State	Ashley Szymanski	Ashley	Szymanski	SR		
Ball State	Viviana Campuzano	Viviana	Campuzano	JR		
Ball State	Avery Kantor	Avery	Kantor	JR		
Ball State	Karli Mercer	Karli	Mercer	JR		
Ball State	Jordanna Phillis	Jordanna	Phillis	JR		
Ball State	Grace Suchecki	Grace	Suchecki	JR		
Ball State	Scarlet Pajer	Scarlet	Pajer	SO		
Ball State	Carley Stalder	Carley	Stalder	SO		
Ball State	Ava Thurston	Ava	Thurston	SO		
Ball State	Emily Bassett	Emily	Bassett	FR		
Ball State	Nicole James	Nicole	James	FR		
Ball State	Alexandra Kent	Alexandra	Kent	FR		
Ball State	Grace Murphy	Grace	Murphy	FR		
Ball State	Mackenzie Showers	Mackenzie	Showers	FR		
Ball State	Lilah Vega	Lilah	Vega	FR		
Boise State	Carly Buell	Carly	Buell	SR		
Boise State	Julia Krzywanski	Julia	Krzywanski	SR		
Boise State	Mahleea Werline	Mahleea	Werline	SR		
Boise State	Bridget Kemp	Bridget	Kemp	JR		
Boise State	Delaney Reeves	Delaney	Reeves	JR		
Boise State	Kristina Shchennikova	Kristina	Shchennikova	JR		
Boise State	Nesia Bat Yehudah	Nesia	Bat Yehudah	SO		
Boise State	Lexi Caffall	Lexi	Caffall	SO		
Boise State	Bella Delarosa	Bella	Delarosa	SO		
Boise State	Rilyn Harris	Rilyn	Harris	SO		
Boise State	Miraya Nero	Miraya	Nero	SO		
Boise State	Sydnie Whipple	Sydnie	Whipple	SO		
Boise State	Giovannina Beltra	Giovannina	Beltra	FR		
Boise State	Morgan Clements	Morgan	Clements	FR		
Boise State	Kaitlyn Cohen	Kaitlyn	Cohen	FR		
Boise State	Kira Keller	Kira	Keller	FR		
Boise State	Lorelei Necessary	Lorelei	Necessary	FR		
Boise State	Kate Waldock	Kate	Waldock	FR		
Bowling Green	Faye Dubin	Faye	Dubin	SR		
Bowling Green	Megan Dzialo	Megan	Dzialo	SR		
Bowling Green	Teegan Milligan	Teegan	Milligan	SR		
Bowling Green	Nadia Parente	Nadia	Parente	SR		
Bowling Green	Keira Thornton	Keira	Thornton	SR		
Bowling Green	Landyn Williams	Landyn	Williams	SR		
Bowling Green	Emily Gianfrancesco	Emily	Gianfrancesco	JR		
Bowling Green	Taylor Wurtz	Taylor	Wurtz	JR		
Bowling Green	Natasha Lopez	Natasha	Lopez	SO		
Bowling Green	Johanna Sasser	Johanna	Sasser	SO		
Bowling Green	Peyton Stanos	Peyton	Stanos	SO		
Bowling Green	Addie Tandeski	Addie	Tandeski	SO		
Bowling Green	Abrielle Blyth	Abrielle	Blyth	FR		
Bowling Green	Reagan Frazee	Reagan	Frazee	FR		
Bowling Green	Cece Park	Cece	Park	FR		
Bowling Green	Elena Pipkin	Elena	Pipkin	FR		
Bowling Green	Emma Roberts	Emma	Roberts	FR		
Bridgeport	Quinn Aiken	Quinn	Aiken	5TH		
Bridgeport	Samantha Krenzel	Samantha	Krenzel	5TH		
Bridgeport	Samantha Nokes	Samantha	Nokes	5TH		
Bridgeport	Liz Shrewsbury	Liz	Shrewsbury	5TH		
Bridgeport	Emily Hernandez	Emily	Hernandez	SR		
Bridgeport	Gabrielle Lamb	Gabrielle	Lamb	SR		
Bridgeport	Molly McAleavey	Molly	McAleavey	SR		
Bridgeport	Taylor Pettit	Taylor	Pettit	SR		
Bridgeport	Nova Staruk	Nova	Staruk	SR		
Bridgeport	Emily Turner	Emily	Turner	SR		
Bridgeport	Gracie Walker	Gracie	Walker	SR		
Bridgeport	Lena Coxon	Lena	Coxon	JR		
Bridgeport	Nicole Pujals	Nicole	Pujals	JR		
Bridgeport	Hanna Saylor	Hanna	Saylor	JR		
Bridgeport	Rae Solis	Rae	Solis	JR		
Bridgeport	Veronica Castillo	Veronica	Castillo	SO		
Bridgeport	Delphine Desjardins	Delphine	Desjardins	SO		
Bridgeport	Tylee Pannell	Tylee	Pannell	SO		
Bridgeport	Georgia Reed	Georgia	Reed	SO		
Bridgeport	Marisa Schlossman	Marisa	Schlossman	SO		
Bridgeport	Belle Schmidt	Belle	Schmidt	SO		
Bridgeport	Kayla Algeri	Kayla	Algeri	FR		
Bridgeport	Maya Bock	Maya	Bock	FR		
Bridgeport	Emma Centopani	Emma	Centopani	FR		
Bridgeport	Jenna Garofolo	Jenna	Garofolo	FR		
Bridgeport	Liberty Kenney	Liberty	Kenney	FR		
Bridgeport	Emma McCarte	Emma	McCarte	FR		
Bridgeport	Chase Morrow	Chase	Morrow	FR		
Bridgeport	Ella Pereira	Ella	Pereira	FR		
Bridgeport	Mycky Rosales	Mycky	Rosales	FR		
Bridgeport	Brooklyn Stephenson	Brooklyn	Stephenson	FR		
Brockport	Alessia Russo	Alessia	Russo	5TH		
Brockport	Kiara Hockman	Kiara	Hockman	SR		
Brockport	Lienna Kay	Lienna	Kay	SR		
Brockport	Julia Klucinec	Julia	Klucinec	SR		
Brockport	Emma Brookins	Emma	Brookins	JR		
Brockport	Shannon Gibbs	Shannon	Gibbs	JR		
Brockport	Kayla Gleason	Kayla	Gleason	JR		
Brockport	Emma Langdon	Emma	Langdon	JR		
Brockport	Charlotte Raymond	Charlotte	Raymond	JR		
Brockport	Jamarie Saravia	Jamarie	Saravia	JR		
Brockport	Alexis Schulman	Alexis	Schulman	JR		
Brockport	Camille DeRienzo	Camille	DeRienzo	SO		
Brockport	Mila Halpin	Mila	Halpin	SO		
Brockport	Brianna Hawthorne	Brianna	Hawthorne	SO		
Brockport	McKenna Hoffmann	McKenna	Hoffmann	SO		
Brockport	Emily Kukura	Emily	Kukura	SO		
Brockport	Estelle LeBoeuf	Estelle	LeBoeuf	SO		
Brockport	Calissa Nisson	Calissa	Nisson	SO		
Brockport	Maria Pell	Maria	Pell	SO		
Brockport	Celina Satter	Celina	Satter	SO		
Brockport	Alyssa Strain	Alyssa	Strain	SO		
Brockport	Emily Collins	Emily	Collins	FR		
Brockport	Madeline Danz	Madeline	Danz	FR		
Brockport	Abagail Early	Abagail	Early	FR		
Brockport	Chase Logan	Chase	Logan	FR		
Brockport	Avery Clare Moffitt	Avery Clare	Moffitt	FR		
Brockport	Maria Paduano	Maria	Paduano	FR		
Brockport	Ava Schneider	Ava	Schneider	FR		
Brockport	Helena Stewart	Helena	Stewart	FR		
Brown	Talia Blythe	Talia	Blythe	SR		
Brown	Emily Ford	Emily	Ford	SR		
Brown	Alexa Shields	Alexa	Shields	SR		
Brown	Lindsay Van Eyk	Lindsay	Van Eyk	SR		
Brown	Lindsey Yang	Lindsey	Yang	SR		
Brown	Daisy Fallon	Daisy	Fallon	JR		
Brown	Gianna Martoccia	Gianna	Martoccia	JR		
Brown	Gabby Mautner	Gabby	Mautner	JR		
Brown	Maeve McIlroy	Maeve	McIlroy	JR		
Brown	Avery Walters	Avery	Walters	JR		
Brown	Addy Whiteside	Addy	Whiteside	JR		
Brown	Lulu Ton-That	Lulu	Ton-That	SO		
Brown	Sophie Tressler	Sophie	Tressler	SO		
Brown	Wailana Whitford	Wailana	Whitford	SO		
Brown	Isla Finn	Isla	Finn	FR		
Brown	Summer Hall	Summer	Hall	FR		
Brown	Maddie Migliero	Maddie	Migliero	FR		
Brown	Sarah Serrano	Sarah	Serrano	FR		
Brown	Mary Vines	Mary	Vines	FR		
BYU	Brynlee Broekman	Brynlee	Broekman	SR		
BYU	Kauri Hansen	Kauri	Hansen	SR	Kauri Hunsaker	
BYU	Chloee Hoke	Chloee	Hoke	SR		
BYU	Ava Miller	Ava	Miller	SR	Ava Jorgensen	
BYU	Addilyn Glazier	Addilyn	Glazier	JR		
BYU	Mya Sanches	Mya	Sanches	JR	Mya Kirkham	
BYU	Deborah Silva	Deborah	Silva	JR		
BYU	Jersie Arbon	Jersie	Arbon	SO		
BYU	Emilie Chandler	Emilie	Chandler	SO		
BYU	Ellie Ermisch	Ellie	Ermisch	SO		
BYU	Zoe Hale	Zoe	Hale	SO		
BYU	Hazel Smith	Hazel	Smith	SO		
BYU	Scarlett Sonnenberg	Scarlett	Sonnenberg	SO		
BYU	Daisy Stephenson	Daisy	Stephenson	SO		
BYU	Audrey Thomas	Audrey	Thomas	SO		
BYU	Sophia Friedson	Sophia	Friedson	FR		
BYU	Reese Nichols	Reese	Nichols	FR		
BYU	Carly Weinberg	Carly	Weinberg	FR		
California	Brandi Kikuno	Brandi	Kikuno	SR		
California	Kyen Snow	Kyen	Snow	SR	Kyen Mayhew	
California	Annalise Newman-Achee	Annalise	Newman-Achee	R-JR		
California	CJ Keuneke	CJ	Keuneke	JR		
California	Sage Melkonian	Sage	Melkonian	JR		
California	Aberdeen O'Driscoll	Aberdeen	O'Driscoll	JR		
California	Lisa Szeibert	Lisa	Szeibert	JR		
California	Brianna Taurek	Brianna	Taurek	JR		
California	Jillian Silvers	Jillian	Silvers	R-SO		
California	Ava Banks	Ava	Banks	SO		
California	Maddison Hajjar	Maddison	Hajjar	SO		
California	Sarah Lee	Sarah	Lee	SO		
California	Tonya Paulsson	Tonya	Paulsson	SO		
California	Lucia Scott	Lucia	Scott	SO		
California	Lucy Eanes	Lucy	Eanes	FR		
California	Jade Gola	Jade	Gola	FR		
California	Denisa Golgota	Denisa	Golgota	FR		
California	Adilenne Holt	Adilenne	Holt	FR		
California	Ema Kandalova	Ema	Kandalova	FR		
California	Ella Rausa	Ella	Rausa	FR		
California	Nia Thomas	Nia	Thomas	FR		
Centenary	Hayden Cagle	Hayden	Cagle	SR		
Centenary	Molly English	Molly	English	SR		
Centenary	Olivia Montgomery	Olivia	Montgomery	SR		
Centenary	Olivia Williams	Olivia	Williams	SR		
Centenary	Peyton Burford	Peyton	Burford	JR		
Centenary	Skyla Cruz	Skyla	Cruz	JR		
Centenary	Chloe Gilbert	Chloe	Gilbert	JR		
Centenary	Anna Ichiba	Anna	Ichiba	JR		
Centenary	Erin Pinder	Erin	Pinder	JR		
Centenary	Leila Dunlavy	Leila	Dunlavy	SO		
Centenary	Mallory Stephens	Mallory	Stephens	SO		
Centenary	Nyah Washington	Nyah	Washington	SO		
Centenary	Kaitlyn Faulk	Kaitlyn	Faulk	FR		
Centenary	Kayla Fisher	Kayla	Fisher	FR		
Centenary	Bailee Jones	Bailee	Jones	FR		
Centenary	Lily Claire McDonald	Lily Claire	McDonald	FR		
Centenary	Maddy Shippey	Maddy	Shippey	FR		
Centenary	Andrea Yoder	Andrea	Yoder	FR		
Central Michigan	Jenna Germond	Jenna	Germond	SR		
Central Michigan	Gabrielle Johnson	Gabrielle	Johnson	SR		
Central Michigan	Heather Parker	Heather	Parker	SR		
Central Michigan	Zoie Pelfrey	Zoie	Pelfrey	SR		
Central Michigan	Samantha Shannon	Samantha	Shannon	SR		
Central Michigan	Olivia Dittmer	Olivia	Dittmer	JR		
Central Michigan	Abby Izaks	Abby	Izaks	JR		
Central Michigan	Alisia Murray	Alisia	Murray	JR		
Central Michigan	Kaitlyn Schwab	Kaitlyn	Schwab	JR		
Central Michigan	Ava Wellmeier	Ava	Wellmeier	JR		
Central Michigan	Maylee Wendle	Maylee	Wendle	JR		
Central Michigan	Zoe Zimmerman	Zoe	Zimmerman	JR		
Central Michigan	Paige Hasling	Paige	Hasling	SO		
Central Michigan	Alexandra Reddick	Alexandra	Reddick	SO		
Central Michigan	Ashlyn Rickards	Ashlyn	Rickards	SO		
Central Michigan	Maeve Ruble	Maeve	Ruble	SO		
Central Michigan	Erin Bacciocco	Erin	Bacciocco	FR		
Central Michigan	Chloe Callo	Chloe	Callo	FR		
Central Michigan	Alexis Fundich	Alexis	Fundich	FR		
Central Michigan	Seren Jackson	Seren	Jackson	FR		
Clemson	Ava Piedrahita	Ava	Piedrahita	5TH		
Clemson	Paige Anastasi	Paige	Anastasi	SR		
Clemson	Takoda Berry	Takoda	Berry	SR		
Clemson	Sierra Church	Sierra	Church	SR		
Clemson	Maggie Holman	Maggie	Holman	SR		
Clemson	Quinn Kuhl	Quinn	Kuhl	SR		
Clemson	Grace Lacrosse	Grace	Lacrosse	SR		
Clemson	Lilly Lippeatt	Lilly	Lippeatt	SR		
Clemson	Kate Bryant	Kate	Bryant	JR		
Clemson	Anna Flynn Cashion	Anna Flynn	Cashion	JR		
Clemson	Hannah Clark	Hannah	Clark	JR		
Clemson	Haylee Hardin	Haylee	Hardin	JR		
Clemson	Emma Malewski	Emma	Malewski	SO		
Clemson	Sophie Stuart	Sophie	Stuart	SO		
Clemson	Yuri Dunlap	Yuri	Dunlap	FR		
Clemson	Ella Oprea	Ella	Oprea	FR		
Clemson	Morgan Reihl	Morgan	Reihl	FR		
Clemson	Audrey Snyder	Audrey	Snyder	FR		
Clemson	Sydney Snyder	Sydney	Snyder	FR		
Clemson	Makayla Torres-Melton	Makayla	Torres-Melton	FR		
Cornell	Macy Armstrong	Macy	Armstrong	SR		
Cornell	Avery Byun	Avery	Byun	SR		
Cornell	Josie Moylan	Josie	Moylan	SR		
Cornell	Addy Rothstein	Addy	Rothstein	SR		
Cornell	Natalia Tehrani	Natalia	Tehrani	SR		
Cornell	Sarah Goetter	Sarah	Goetter	JR		
Cornell	Taylor Gomez	Taylor	Gomez	JR		
Cornell	Dahlia Jhaveri	Dahlia	Jhaveri	JR		
Cornell	Anne Mackenzie	Anne	Mackenzie	JR		
Cornell	Ava Schenck-Davis	Ava	Schenck-Davis	JR		
Cornell	Nora Sherman	Nora	Sherman	JR		
Cornell	Ella Fox	Ella	Fox	SO		
Cornell	Lauren Golioto	Lauren	Golioto	SO		
Cornell	Clara Jones	Clara	Jones	SO		
Cornell	Grace McLean	Grace	McLean	SO		
Cornell	Noelle Wojcik	Noelle	Wojcik	SO		
Cornell	Kristen Young	Kristen	Young	SO		
Cornell	Hannah Grant	Hannah	Grant	FR		
Cornell	Jernee Lin	Jernee	Lin	FR		
Cornell	Eva Linneman	Eva	Linneman	FR		
Cornell	Lucy Lyakhovitski	Lucy	Lyakhovitski	FR		
Cornell	Lia Michael	Lia	Michael	FR		
Cornell	Maggie Rihn	Maggie	Rihn	FR		
Cortland	Autumn Adkins	Autumn	Adkins	SR		
Cortland	Rory Allan	Rory	Allan	SR		
Cortland	Kyleigh Brown	Kyleigh	Brown	SR		
Cortland	Victoria Cave	Victoria	Cave	SR		
Cortland	Taylor Goldstein	Taylor	Goldstein	SR		
Cortland	Amy Hamilton	Amy	Hamilton	SR		
Cortland	Kathryn McSweeny	Kathryn	McSweeny	SR		
Cortland	Samantha Meadows	Samantha	Meadows	SR		
Cortland	Alexa Rose Pahila	Alexa Rose	Pahila	SR		
Cortland	Lexi Weber	Lexi	Weber	SR		
Cortland	Kiana Wong	Kiana	Wong	SR		
Cortland	Tayah Graham	Tayah	Graham	JR		
Cortland	Aria Roberts	Aria	Roberts	JR		
Cortland	Emily Baradic	Emily	Baradic	SO		
Cortland	Taylor Beers	Taylor	Beers	SO		
Cortland	Shyann Bootman	Shyann	Bootman	SO		
Cortland	Olivia Chapman	Olivia	Chapman	SO		
Cortland	Carly Musschoot	Carly	Musschoot	SO		
Cortland	Anna Ockerbloom	Anna	Ockerbloom	SO		
Cortland	Arlia Charos	Arlia	Charos	FR		
Cortland	Autumn Doslop-Land	Autumn	Doslop-Land	FR		
Cortland	Leighton Maltby	Leighton	Maltby	FR		
Cortland	Dylan Santos	Dylan	Santos	FR		
Cortland	Madison Scranton	Madison	Scranton	FR		
Cortland	Vanessa Uvaydov	Vanessa	Uvaydov	FR		
Denver	Ashley Gallen	Ashley	Gallen	SR		
Denver	Amanda Hargraves	Amanda	Hargraves	SR		
Denver	Maddison Reidenbach	Maddison	Reidenbach	SR		
Denver	Sophie Hampp	Sophie	Hampp	JR		
Denver	Addison Hewitt	Addison	Hewitt	JR		
Denver	Megan Aamold	Megan	Aamold	SO		
Denver	Shyla Bhatia	Shyla	Bhatia	SO		
Denver	Sevana Kasparian	Sevana	Kasparian	SO		
Denver	Kaitlynd Kastl	Kaitlynd	Kastl	SO		
Denver	Terra Rutter	Terra	Rutter	SO		
Denver	Abby Steeley	Abby	Steeley	SO		
Denver	Lily Caranci	Lily	Caranci	FR		
Denver	Emerson Gaa	Emerson	Gaa	FR		
Denver	Stefanie Gatin	Stefanie	Gatin	FR		
Denver	Michelle Lin	Michelle	Lin	FR		
Denver	Kennedy Welsh	Kennedy	Welsh	FR		
Denver	Delilah Zepeda-Orth	Delilah	Zepeda-Orth	FR		
Eastern Michigan	Abby Brushwood	Abby	Brushwood	SR		
Eastern Michigan	Gwendelyn Cantu	Gwendelyn	Cantu	SR		
Eastern Michigan	Katin Childress	Katin	Childress	SR		
Eastern Michigan	Genae Daniel	Genae	Daniel	SR		
Eastern Michigan	Kendall Landry	Kendall	Landry	SR		
Eastern Michigan	Brooke Maycroft	Brooke	Maycroft	SR		
Eastern Michigan	Jacquelyn Patterson	Jacquelyn	Patterson	SR		
Eastern Michigan	Sanai Evans	Sanai	Evans	JR		
Eastern Michigan	Keeley Kohler	Keeley	Kohler	JR		
Eastern Michigan	Brianna Lucas	Brianna	Lucas	JR		
Eastern Michigan	Elise Ritzenthaler	Elise	Ritzenthaler	JR		
Eastern Michigan	Analiah Solorio	Analiah	Solorio	JR		
Eastern Michigan	Jaelyn Stetz	Jaelyn	Stetz	JR		
Eastern Michigan	Savanna Dunwoody	Savanna	Dunwoody	SO		
Eastern Michigan	Adysen Mazzoni	Adysen	Mazzoni	SO		
Eastern Michigan	Macy Nihart	Macy	Nihart	SO		
Eastern Michigan	Georgie Slack	Georgie	Slack	SO		
Eastern Michigan	McCartney Bazar	McCartney	Bazar	FR		
Eastern Michigan	Lila Bulger	Lila	Bulger	FR		
Eastern Michigan	Karalyn Key	Karalyn	Key	FR		
Eastern Michigan	Bailee Norris	Bailee	Norris	FR		
Eastern Michigan	Riley Sheppard	Riley	Sheppard	FR		
Florida	Alyssa Arana	Alyssa	Arana	SR		
Florida	Kayla DiCello	Kayla	DiCello	SR		
Florida	Gabby Disidore	Gabby	Disidore	SR		
Florida	Danie Ferris	Danie	Ferris	SR		
Florida	Anya Pilgrim	Anya	Pilgrim	SR		
Florida	Skye Blakely	Skye	Blakely	JR		
Florida	Taylor Clark	Taylor	Clark	JR		
Florida	Jayla Booker	Jayla	Booker	SO		
Florida	Amelia Disidore	Amelia	Disidore	SO		
Florida	Madelyn Dorbin	Madelyn	Dorbin	SO		
Florida	Jocelyn Sasson	Jocelyn	Sasson	SO		
Florida	Carsyn Coleman	Carsyn	Coleman	FR		
Florida	Ella Fine	Ella	Fine	FR		
Florida	Kieryn Finnell	Kieryn	Finnell	FR		
Florida	Simone Rose	Simone	Rose	FR		
George Washington	Kasey Burke	Kasey	Burke	5TH		
George Washington	Reese DeHaan	Reese	DeHaan	5TH		
George Washington	Delaney DeHaan	Delaney	DeHaan	SR		
George Washington	Brooke Izzo	Brooke	Izzo	SR		
George Washington	Maya Peters	Maya	Peters	SR		
George Washington	Zoe Safran	Zoe	Safran	JR		
George Washington	Haley Suzuki	Haley	Suzuki	JR		
George Washington	Natalie Thomas	Natalie	Thomas	JR		
George Washington	Emma Garner	Emma	Garner	SO		
George Washington	Alison Mun	Alison	Mun	SO		
George Washington	Luiselena Rodriguez	Luiselena	Rodriguez	SO		
George Washington	Aspen Tucker	Aspen	Tucker	SO		
George Washington	Sarah Aldrich	Sarah	Aldrich	FR		
George Washington	Sophia Marks	Sophia	Marks	FR		
George Washington	Piper Mullin	Piper	Mullin	FR		
George Washington	Bridget Sullivan	Bridget	Sullivan	FR		
Georgia	Jaydah Battle	Jaydah	Battle	SR		
Georgia	Lily Smith	Lily	Smith	SR		
Georgia	Holly Snyder	Holly	Snyder	SR		
Georgia	Anya Turner	Anya	Turner	SR		
Georgia	Ady Wahl	Ady	Wahl	SR		
Georgia	Nyla Aquino	Nyla	Aquino	JR		
Georgia	Brooke Gleichowski	Brooke	Gleichowski	JR		
Georgia	Emma Mason	Emma	Mason	JR		
Georgia	Joscelyn Roberson	Joscelyn	Roberson	JR		
Georgia	Harley Tomlin	Harley	Tomlin	JR		
Georgia	Avery Moll	Avery	Moll	SO		
Georgia	Brooke Pierson	Brooke	Pierson	SO		
Georgia	Autumn Reingold	Autumn	Reingold	SO		
Georgia	CaMarah Williams	CaMarah	Williams	SO		
Georgia	Kelise Woolford	Kelise	Woolford	SO		
Georgia	Natalia Jacoby	Natalia	Jacoby	FR		
Georgia	Jazmyn Jimenez	Jazmyn	Jimenez	FR		
Georgia	Jada Kim	Jada	Kim	FR		
Georgia	Kendall Knox	Kendall	Knox	FR		
Georgia	Sutton Strasser	Sutton	Strasser	FR		
Greenville	Emma Brannon	Emma	Brannon	SR		
Greenville	Diamond Cook	Diamond	Cook	SR		
Greenville	Isabella Feltman	Isabella	Feltman	SR		
Greenville	Elli Schnieders	Elli	Schnieders	SR		
Greenville	Olivia Tocco	Olivia	Tocco	SR		
Greenville	Matilda Brougham	Matilda	Brougham	JR		
Greenville	Mya Caines	Mya	Caines	SO		
Greenville	Reese Clapper	Reese	Clapper	SO		
Greenville	Aubrey Kenimer	Aubrey	Kenimer	SO		
Greenville	Laila Manley	Laila	Manley	SO		
Greenville	Maycee McKnight	Maycee	McKnight	SO		
Greenville	Naima Murray	Naima	Murray	SO		
Greenville	Rachel Smieja	Rachel	Smieja	SO		
Greenville	Alexis Stonebraker	Alexis	Stonebraker	SO		
Greenville	Izabella Yanis	Izabella	Yanis	SO		
Greenville	Roya Zehtab	Roya	Zehtab	SO		
Greenville	Savannah Devlin	Savannah	Devlin	FR		
Greenville	Macyn French	Macyn	French	FR		
Greenville	Kassadi Marion	Kassadi	Marion	FR		
Greenville	Corrina Merchant	Corrina	Merchant	FR		
Greenville	Marissa Rosa	Marissa	Rosa	FR		
Greenville	Charlie Wolfe	Charlie	Wolfe	FR		
Gustavus Adolphus	CeCe Athie	CeCe	Athie	SR		
Gustavus Adolphus	Mollie Ruch	Mollie	Ruch	SR		
Gustavus Adolphus	Kate Clairmont	Kate	Clairmont	JR		
Gustavus Adolphus	Meg Gille	Meg	Gille	JR		
Gustavus Adolphus	Malia Narciso	Malia	Narciso	JR		
Gustavus Adolphus	Autumn Schmidt	Autumn	Schmidt	JR		
Gustavus Adolphus	Mariah Sikon	Mariah	Sikon	JR		
Gustavus Adolphus	Cara Wong	Cara	Wong	JR		
Gustavus Adolphus	Makenna Aldrich	Makenna	Aldrich	SO		
Gustavus Adolphus	Lacey Belcher	Lacey	Belcher	SO		
Gustavus Adolphus	Veanni Brown	Veanni	Brown	SO		
Gustavus Adolphus	Ellason Collier	Ellason	Collier	SO		
Gustavus Adolphus	Hailey Henry	Hailey	Henry	SO		
Gustavus Adolphus	Jenna Huikko	Jenna	Huikko	SO		
Gustavus Adolphus	Morgan Kilpatrick	Morgan	Kilpatrick	SO		
Gustavus Adolphus	Zara Reboks	Zara	Reboks	SO		
Gustavus Adolphus	Scarlett Voss	Scarlett	Voss	SO		
Gustavus Adolphus	Abby Khamvongsa	Abby	Khamvongsa	FR		
Gustavus Adolphus	Avery LeMonds	Avery	LeMonds	FR		
Gustavus Adolphus	Meelah Moore	Meelah	Moore	FR		
Gustavus Adolphus	Caroline Pruett	Caroline	Pruett	FR		
Gustavus Adolphus	Sarah Reber	Sarah	Reber	FR		
Gustavus Adolphus	Julia Ruegg	Julia	Ruegg	FR		
Gustavus Adolphus	Addy Scarratt	Addy	Scarratt	FR		
Hamline	Katie Chai-Mulkerin	Katie	Chai-Mulkerin	5TH		
Hamline	Anna Beaudry	Anna	Beaudry	SR		
Hamline	Riley Gianotti	Riley	Gianotti	SR		
Hamline	Riley Hintz	Riley	Hintz	SR		
Hamline	Avery Hitchcock	Avery	Hitchcock	SR		
Hamline	Anna Johnson	Anna	Johnson	SR		
Hamline	Kaitlyn Morgan	Kaitlyn	Morgan	SR		
Hamline	Cailey Price	Cailey	Price	SR		
Hamline	Emma Witterstaetter	Emma	Witterstaetter	SR		
Hamline	Zoey Danzinger	Zoey	Danzinger	JR		
Hamline	Maura Erickson	Maura	Erickson	JR		
Hamline	Ashley Savell	Ashley	Savell	JR		
Hamline	Ava Walters	Ava	Walters	JR		
Hamline	Zoey Zirbel	Zoey	Zirbel	JR		
Hamline	Carly Banta	Carly	Banta	SO		
Hamline	RyLe Foldhazi	RyLe	Foldhazi	SO		
Hamline	Clara Giles	Clara	Giles	SO		
Hamline	Caroline Guptill	Caroline	Guptill	SO		
Hamline	Jozlynn Jansen	Jozlynn	Jansen	SO		
Hamline	Maya Schlauderaff	Maya	Schlauderaff	SO		
Hamline	Samantha Trujillo	Samantha	Trujillo	SO		
Hamline	Samantha Andrews	Samantha	Andrews	FR		
Hamline	Hannah Dapelo	Hannah	Dapelo	FR		
Hamline	Julia Glasser	Julia	Glasser	FR		
Hamline	Fiona McCloskey	Fiona	McCloskey	FR		
Hamline	Peyton McNulty	Peyton	McNulty	FR		
Hamline	Sarah Raffety	Sarah	Raffety	FR		
Hamline	Evelyn Saxton	Evelyn	Saxton	FR		
Hamline	Mireia Vargas Tomas	Mireia	Vargas Tomas	FR		
Hamline	Airee Wells	Airee	Wells	FR		
Hamline	Grace Wender	Grace	Wender	FR		
Illinois	Alea Byrne	Alea	Byrne	5TH		
Illinois	Paige Thaxton	Paige	Thaxton	5TH		
Illinois	Olivia Coppola	Olivia	Coppola	SR		
Illinois	Destiny Denning	Destiny	Denning	SR		
Illinois	Lyden Saltness	Lyden	Saltness	SR		
Illinois	Chloe Cho	Chloe	Cho	JR		
Illinois	Rachel Goldstein	Rachel	Goldstein	JR		
Illinois	Eden King	Eden	King	JR		
Illinois	Summer Clancy	Summer	Clancy	SO		
Illinois	Skylar Ray Dixon	Skylar Ray	Dixon	SO		
Illinois	Sydney Enriquez	Sydney	Enriquez	SO		
Illinois	Piper Gow	Piper	Gow	SO		
Illinois	Callie Kauffman	Callie	Kauffman	SO		
Illinois	Peyton Nock	Peyton	Nock	SO		
Illinois	Hayden Seymour	Hayden	Seymour	SO		
Illinois	Judy Abdalla	Judy	Abdalla	FR		
Illinois	Sirine Abouelhoda	Sirine	Abouelhoda	FR		
Illinois	Julia Funaro	Julia	Funaro	FR		
Illinois	Neela Nicholson	Neela	Nicholson	FR		
Illinois	Logan Otteson	Logan	Otteson	FR		
Illinois State	Mia Oh	Mia	Oh	5TH		
Illinois State	Courtney Woods	Courtney	Woods	5TH		
Illinois State	Madyson Baucom	Madyson	Baucom	SR		
Illinois State	Emalee Frost	Emalee	Frost	SR		
Illinois State	Abbey Harris	Abbey	Harris	JR		
Illinois State	Audrey Hiatt	Audrey	Hiatt	JR		
Illinois State	Savannah Ray	Savannah	Ray	JR		
Illinois State	Sammie Wolff	Sammie	Wolff	JR		
Illinois State	Kamryn Banach	Kamryn	Banach	SO		
Illinois State	Mia Foy	Mia	Foy	SO		
Illinois State	Jercy Koliego	Jercy	Koliego	SO		
Illinois State	Mia Leblanc	Mia	Leblanc	SO		
Illinois State	Lyla Briggs	Lyla	Briggs	FR		
Illinois State	Carmen Derriso	Carmen	Derriso	FR		
Illinois State	Sophia Mapstone	Sophia	Mapstone	FR		
Illinois State	Lily Price	Lily	Price	FR		
Illinois State	Paige Reitan	Paige	Reitan	FR		
Illinois State	Skylar Sensi	Skylar	Sensi	FR		
Illinois State	Halle Sutton	Halle	Sutton	FR		
Iowa	Caitlin McWilliams	Caitlin	McWilliams	5TH		
Iowa	Alyse Karenbauer	Alyse	Karenbauer	SR		
Iowa	Ella Schell	Ella	Schell	SR		
Iowa	Eva Volpe	Eva	Volpe	SR		
Iowa	Jersey Bingman	Jersey	Bingman	JR		
Iowa	Cassie Lee	Cassie	Lee	JR		
Iowa	Aurélie Tran	Aurélie	Tran	JR		
Iowa	Sydney Turner	Sydney	Turner	JR		
Iowa	Reese Wilson	Reese	Wilson	JR		
Iowa	Maggie Ball	Maggie	Ball	SO		
Iowa	Daisy Bowles	Daisy	Bowles	SO		
Iowa	Stella DePaola	Stella	DePaola	SO		
Iowa	Sophie Schriever	Sophie	Schriever	SO		
Iowa	Sophia Cassese	Sophia	Cassese	FR		
Iowa	Emma Friedman	Emma	Friedman	FR		
Iowa	Lindsey Merdes	Lindsey	Merdes	FR		
Iowa	Mackenzie Osborne	Mackenzie	Osborne	FR		
Iowa	Leah Urnikis	Leah	Urnikis	FR		
Iowa	Sydney Williams	Sydney	Williams	FR		
Ithaca	Taylor Arias	Taylor	Arias	SR		
Ithaca	Lauren Babineaux	Lauren	Babineaux	SR		
Ithaca	Anya Kraenzel	Anya	Kraenzel	SR		
Ithaca	Hana Miller	Hana	Miller	SR		
Ithaca	Hali Seligman	Hali	Seligman	SR		
Ithaca	Natalie Steed	Natalie	Steed	SR		
Ithaca	Madelynn Farragher	Madelynn	Farragher	JR		
Ithaca	Mya John	Mya	John	JR		
Ithaca	Jessica Schmitz	Jessica	Schmitz	JR		
Ithaca	Camden Contakos	Camden	Contakos	SO		
Ithaca	Léanne Desjardins	Léanne	Desjardins	SO		
Ithaca	Emili Horike	Emili	Horike	SO		
Ithaca	Lucy Kaupp	Lucy	Kaupp	SO		
Ithaca	Olivia Lane	Olivia	Lane	SO		
Ithaca	Kaitlyn Micale	Kaitlyn	Micale	SO		
Ithaca	Gianna Scivetti	Gianna	Scivetti	SO		
Ithaca	Sh'Nai Thompson	Sh'Nai	Thompson	SO		
Ithaca	Katherine Cudmore	Katherine	Cudmore	FR		
Ithaca	Taylor Goering	Taylor	Goering	FR		
Ithaca	Zoey Hire	Zoey	Hire	FR		
Ithaca	Kenzie Jakubauskas	Kenzie	Jakubauskas	FR		
Ithaca	Niamh Kernan	Niamh	Kernan	FR		
Ithaca	Gia Kupsky	Gia	Kupsky	FR		
Ithaca	Arya Page	Arya	Page	FR		
Ithaca	Liana Puga	Liana	Puga	FR		
Kent State	Heidi Schultz	Heidi	Schultz	5TH		
Kent State	Nene Alvine	Nene	Alvine	SR		
Kent State	Dani Fuertez	Dani	Fuertez	SR		
Kent State	Grace Knurek	Grace	Knurek	SR		
Kent State	Ashley Morgan	Ashley	Morgan	SR		
Kent State	Kaileigh Norton	Kaileigh	Norton	SR		
Kent State	Gabby Riley	Gabby	Riley	SR		
Kent State	Sophia Balko	Sophia	Balko	JR		
Kent State	Alexandria Call	Alexandria	Call	JR		
Kent State	Gabby Espinoza	Gabby	Espinoza	JR		
Kent State	Emmy Graff	Emmy	Graff	JR		
Kent State	Isabella Marques	Isabella	Marques	JR		
Kent State	Anika Most	Anika	Most	JR		
Kent State	Taylor Archambeau	Taylor	Archambeau	SO		
Kent State	Lana Mast	Lana	Mast	SO		
Kent State	Ashlyn Pearson	Ashlyn	Pearson	SO		
Kent State	Ashlynd Werner	Ashlynd	Werner	SO		
Kent State	Cailyn Havecker	Cailyn	Havecker	FR		
Kent State	Rani Nigam	Rani	Nigam	FR		
Kent State	Chloe Ross	Chloe	Ross	FR		
Kent State	Libby Tobias	Libby	Tobias	FR		
Kent State	Jaime Trevino	Jaime	Trevino	FR		
Kentucky	Creslyn Brose	Creslyn	Brose	SR		
Kentucky	Cadence Gormley	Cadence	Gormley	SR		
Kentucky	Sharon Lee	Sharon	Lee	SR		
Kentucky	Cecily Rizo	Cecily	Rizo	SR		
Kentucky	Delaynee Rodriguez	Delaynee	Rodriguez	SR		
Kentucky	Chesney Bennett	Chesney	Bennett	JR		
Kentucky	Carly Busch	Carly	Busch	JR		
Kentucky	Callie Gardner	Callie	Gardner	JR		
Kentucky	Veronica Mandriota	Veronica	Mandriota	JR		
Kentucky	Ryan Noonan	Ryan	Noonan	JR		
Kentucky	Talia Cotter	Talia	Cotter	SO		
Kentucky	Addisyn Hofseth	Addisyn	Hofseth	SO		
Kentucky	Sabrina Nemcek	Sabrina	Nemcek	SO		
Kentucky	Lily Thaxton	Lily	Thaxton	SO		
Kentucky	Gabriella Van Frayen	Gabriella	Van Frayen	SO		
Kentucky	Gabriella Andexser	Gabriella	Andexser	FR		
Kentucky	Julia Cotter	Julia	Cotter	FR		
Kentucky	Ariana Frechette	Ariana	Frechette	FR		
Kentucky	Mylee Grant	Mylee	Grant	FR		
Kentucky	Jayla Hoeck	Jayla	Hoeck	FR		
Kentucky	Taylor Maye	Taylor	Maye	FR		
Long Island	Kady Bills-McCoy	Kady	Bills-McCoy	SR		
Long Island	Brisa Carraro	Brisa	Carraro	SR		
Long Island	Alina Danilchenko	Alina	Danilchenko	SR		
Long Island	Danyella Holmes	Danyella	Holmes	SR		
Long Island	Maya Oberman	Maya	Oberman	SR		
Long Island	Ellorie Cane	Ellorie	Cane	JR		
Long Island	Kaira Cartwright	Kaira	Cartwright	JR		
Long Island	Zoe Claiborne	Zoe	Claiborne	JR		
Long Island	Carly Kliewer	Carly	Kliewer	JR		
Long Island	Ashley Locker	Ashley	Locker	JR		
Long Island	Raphaelle Perreault	Raphaelle	Perreault	JR		
Long Island	Camille Rasmussen	Camille	Rasmussen	JR		
Long Island	Jordan Villani	Jordan	Villani	JR		
Long Island	Haleigh Welch	Haleigh	Welch	JR		
Long Island	Eden Stippick	Eden	Stippick	SO		
Long Island	Mackenzie Hoffman	Mackenzie	Hoffman	FR		
Long Island	Emily Looney	Emily	Looney	FR		
Long Island	Kallie McCarthy	Kallie	McCarthy	FR		
Long Island	Natalya Scholes	Natalya	Scholes	FR		
LSU	Skyelar Kerico	Skyelar	Kerico	5TH		
LSU	Ariel Posen	Ariel	Posen	5TH		
LSU	Kylie Coen	Kylie	Coen	SR		
LSU	Amari Drayton	Amari	Drayton	SR		
LSU	Jordyn Lyden	Jordyn	Lyden	SR		
LSU	Konnor McClain	Konnor	McClain	SR		
LSU	Madison Ulrich	Madison	Ulrich	SR		
LSU	Kailin Chio	Kailin	Chio	JR		
LSU	Kaliya Lincoln	Kaliya	Lincoln	JR		
LSU	Victoria Roberts	Victoria	Roberts	JR		
LSU	Lexi Zeiss	Lexi	Zeiss	JR		
LSU	Zoe Miller	Zoe	Miller	R-SO		
LSU	Nina Ballou	Nina	Ballou	SO		
LSU	Haley Mustari	Haley	Mustari	SO		
LSU	Elyse Wenner	Elyse	Wenner	SO		
LSU	Annalisa Milton	Annalisa	Milton	FR		
LSU	Malea Milton	Malea	Milton	FR		
LSU	Myla Ruck	Myla	Ruck	FR		
LSU	Audree Valdenarro	Audree	Valdenarro	FR		
Maryland	Nicole King	Nicole	King	5TH		
Maryland	Lauren Brendlinger	Lauren	Brendlinger	SR		
Maryland	Logan Buckmon	Logan	Buckmon	SR		
Maryland	Chelsey Dennis	Chelsey	Dennis	SR		
Maryland	Layla Hammer	Layla	Hammer	SR		
Maryland	Gianna Ruffing	Gianna	Ruffing	SR		
Maryland	Nicollette Crochet	Nicollette	Crochet	JR		
Maryland	Rayna Engelmayer	Rayna	Engelmayer	JR		
Maryland	Rylee Guevara	Rylee	Guevara	JR		
Maryland	Lola Montevago	Lola	Montevago	JR		
Maryland	Aine Reade	Aine	Reade	JR		
Maryland	Sarah Saville	Sarah	Saville	JR		
Maryland	Kayla Shaw	Kayla	Shaw	JR		
Maryland	Addison Bare	Addison	Bare	SO		
Maryland	Emily DeFrees	Emily	DeFrees	SO		
Maryland	Madeline Gershuny	Madeline	Gershuny	SO		
Maryland	Olivia Lang	Olivia	Lang	SO		
Maryland	Sydney Mullen	Sydney	Mullen	SO		
Maryland	Regina Brunson	Regina	Brunson	FR		
Maryland	Mariah Green	Mariah	Green	FR		
Maryland	Kylee McQueen	Kylee	McQueen	FR		
Maryland	Addison Megill	Addison	Megill	FR		
Maryland	Chandler Sims	Chandler	Sims	FR		
Michigan	Kayli Boozer	Kayli	Boozer	SR		
Michigan	Ava Jordan	Ava	Jordan	SR		
Michigan	Haylen Zabrowski	Haylen	Zabrowski	SR		
Michigan	Peyton Davis	Peyton	Davis	JR		
Michigan	Sophia Diaz	Sophia	Diaz	JR		
Michigan	Sophie Parenti	Sophie	Parenti	JR		
Michigan	Jahzara Ranger	Jahzara	Ranger	JR		
Michigan	Audrey Sanger	Audrey	Sanger	JR		
Michigan	Gabrielle Gauger	Gabrielle	Gauger	SO		
Michigan	Anelise Johnson	Anelise	Johnson	SO		
Michigan	Katelyn Kelly	Katelyn	Kelly	SO		
Michigan	Myli Lew	Myli	Lew	SO		
Michigan	Quincy Walters	Quincy	Walters	SO		
Michigan	Ronnie Amey	Ronnie	Amey	FR		
Michigan	Isabelle David	Isabelle	David	FR		
Michigan	Shea Orlando	Shea	Orlando	FR		
Michigan	Liki Raz	Liki	Raz	FR		
Michigan	Virginie Therrien	Virginie	Therrien	FR		
Michigan State	Kendall Abney	Kendall	Abney	SR		
Michigan State	Retoshia Halsell	Retoshia	Halsell	SR		
Michigan State	Emma Misenheimer	Emma	Misenheimer	SR		
Michigan State	Gabi Ortiz	Gabi	Ortiz	SR		
Michigan State	Isabella Trostel	Isabella	Trostel	SR		
Michigan State	Makayla Tucker	Makayla	Tucker	SR		
Michigan State	Abigail Bednar	Abigail	Bednar	JR		
Michigan State	Cady Duplissis	Cady	Duplissis	JR		
Michigan State	Brooke Boggess	Brooke	Boggess	SO		
Michigan State	Jazlynn Chism	Jazlynn	Chism	SO		
Michigan State	Korynne Marquart	Korynne	Marquart	SO		
Michigan State	Riley Fain	Riley	Fain	FR		
Michigan State	Christina Fallon	Christina	Fallon	FR		
Michigan State	Jordyn Johnson	Jordyn	Johnson	FR		
Michigan State	Dana Khalil	Dana	Khalil	FR		
Michigan State	Freya Reid	Freya	Reid	FR		
Michigan State	Jessica Schlegel	Jessica	Schlegel	FR		
Michigan State	Jilleah White	Jilleah	White	FR		
Michigan State	Vanessa Wilson	Vanessa	Wilson	FR		
Minnesota	Brooklyn Rowray	Brooklyn	Rowray	5TH		
Minnesota	Megan Steensland	Megan	Steensland	5TH		
Minnesota	Leah Gonsiorowski	Leah	Gonsiorowski	SR		
Minnesota	Sophia Nguyen	Sophia	Nguyen	SR		
Minnesota	Jenna Olshefski	Jenna	Olshefski	SR		
Minnesota	Sophie Swartzmiller	Sophie	Swartzmiller	SR		
Minnesota	Teryn Crump	Teryn	Crump	JR		
Minnesota	McCauley Harrington	McCauley	Harrington	JR		
Minnesota	Ava Stewart	Ava	Stewart	JR		
Minnesota	Isabella Nguyen	Isabella	Nguyen	SO		
Minnesota	Arianna Ostrum	Arianna	Ostrum	SO		
Minnesota	Lacie Saltzmann	Lacie	Saltzmann	SO		
Minnesota	Frédérique Sgarbossa	Frédérique	Sgarbossa	SO		
Minnesota	Regan Bacciocco	Regan	Bacciocco	FR		
Minnesota	Avalie Brinn	Avalie	Brinn	FR		
Minnesota	Daelin Diaz-Long	Daelin	Diaz-Long	FR		
Minnesota	Lindsay Pseja	Lindsay	Pseja	FR		
Minnesota	Julia Rausa	Julia	Rausa	FR		
Missouri	Jennifer McMillan	Jennifer	McMillan	5TH		
Missouri	Dakota Essenpries	Dakota	Essenpries	SR		
Missouri	Kennedy Griffin	Kennedy	Griffin	SR		
Missouri	Hannah Horton	Hannah	Horton	SR		
Missouri	Ayla Acevedo	Ayla	Acevedo	JR		
Missouri	Railey Jackson	Railey	Jackson	JR		
Missouri	Olivia Kelly	Olivia	Kelly	JR		
Missouri	Kaia Tanskanen	Kaia	Tanskanen	JR		
Missouri	Kimarra Echols	Kimarra	Echols	SO		
Missouri	Bryce Kupbens	Bryce	Kupbens	SO		
Missouri	Maiya Terry	Maiya	Terry	SO		
Missouri	Hayli Westerlind	Hayli	Westerlind	SO		
Missouri	Addison Anderson	Addison	Anderson	FR		
Missouri	Ashtyn Conley	Ashtyn	Conley	FR		
Missouri	Dakota Haynes	Dakota	Haynes	FR		
Missouri	Raegan McCarty	Raegan	McCarty	FR		
Missouri	Kendall Morgan	Kendall	Morgan	FR		
Missouri	Imani White	Imani	White	FR		
NC State	Raina Gandhi	Raina	Gandhi	SR		
NC State	Elle Hadrick	Elle	Hadrick	SR		
NC State	Maddie Hall	Maddie	Hall	SR		
NC State	Katie Harper	Katie	Harper	SR		
NC State	Ashley Knight	Ashley	Knight	SR		
NC State	Lauren Wright	Lauren	Wright	SR		
NC State	Ava Myers	Ava	Myers	JR		
NC State	Kyla Petrocci	Kyla	Petrocci	JR		
NC State	Jenna Rusk	Jenna	Rusk	JR		
NC State	Syniya Thomas	Syniya	Thomas	JR		
NC State	Caroline Volk	Caroline	Volk	JR		
NC State	Emerson Fisk	Emerson	Fisk	SO		
NC State	Autumn Rardin	Autumn	Rardin	SO		
NC State	Elizabeth Strohecker	Elizabeth	Strohecker	SO		
NC State	Adasyn Tackett	Adasyn	Tackett	SO		
NC State	Karina Vega	Karina	Vega	SO		
NC State	Emily Brown	Emily	Brown	FR		
NC State	Mariah Knight	Mariah	Knight	FR		
NC State	Christina Shelton	Christina	Shelton	FR		
NC State	Maggie Waterstreet	Maggie	Waterstreet	FR		
NC State	Grace Weisser	Grace	Weisser	FR		
Nebraska	Isabella Kowan	Isabella	Kowan	5TH		
Nebraska	Olivia Burns	Olivia	Burns	SR		
Nebraska	Whitney Jencks	Whitney	Jencks	SR		
Nebraska	Isabel Sikon	Isabel	Sikon	SR		
Nebraska	Amy Doyle	Amy	Doyle	JR		
Nebraska	Grace Drexler	Grace	Drexler	JR		
Nebraska	Aubree Guinee	Aubree	Guinee	JR		
Nebraska	Molly Peterson	Molly	Peterson	JR		
Nebraska	Isabel Biro	Isabel	Biro	SO		
Nebraska	Hailee Bowen	Hailee	Bowen	SO		
Nebraska	Adriana Consoli	Adriana	Consoli	SO		
Nebraska	Lilia Cosman	Lilia	Cosman	SO		
Nebraska	Karys Griffin	Karys	Griffin	SO		
Nebraska	Peyton Pech	Peyton	Pech	SO		
Nebraska	Tegan Shaver	Tegan	Shaver	SO		
Nebraska	Natalie Burns	Natalie	Burns	FR		
Nebraska	Aaliyah de Sousa	Aaliyah	de Sousa	FR		
Nebraska	Christiane Popovich	Christiane	Popovich	FR		
Nebraska	Brooke Striga	Brooke	Striga	FR		
Nebraska	Kambry Tucker	Kambry	Tucker	FR		
New Hampshire	Zoe Arthur	Zoe	Arthur	SR		
New Hampshire	Anne Challman	Anne	Challman	SR		
New Hampshire	Poulina Minaev	Poulina	Minaev	SR		
New Hampshire	Gwen Ockerbloom	Gwen	Ockerbloom	SR		
New Hampshire	Katelyn Wiederspahn	Katelyn	Wiederspahn	SR		
New Hampshire	Stacy Boss	Stacy	Boss	JR		
New Hampshire	Maria Chronopoulos	Maria	Chronopoulos	JR		
New Hampshire	Mady Harvey	Mady	Harvey	JR		
New Hampshire	Peyton Novinger	Peyton	Novinger	JR		
New Hampshire	Cleante Theoret	Cleante	Theoret	JR		
New Hampshire	Alexa D'Andrea	Alexa	D'Andrea	SO		
New Hampshire	Jade Harden	Jade	Harden	SO		
New Hampshire	Amelia Lannon	Amelia	Lannon	SO		
New Hampshire	Abby Scherban	Abby	Scherban	SO		
New Hampshire	Shannon Stivala	Shannon	Stivala	SO		
New Hampshire	Kate Carollo	Kate	Carollo	FR		
New Hampshire	Hannah Kenniston	Hannah	Kenniston	FR		
New Hampshire	Elizabeth Nordman	Elizabeth	Nordman	FR		
New Hampshire	Whitney Torchia	Whitney	Torchia	FR		
New Hampshire	Ellie Trygstad	Ellie	Trygstad	FR		
North Carolina	Cecilia Cooley	Cecilia	Cooley	5TH		
North Carolina	Elly King	Elly	King	SR		
North Carolina	Neve King	Neve	King	SR		
North Carolina	Jessica Naranjo	Jessica	Naranjo	SR		
North Carolina	Molly Neinstein	Molly	Neinstein	SR		
North Carolina	Camryn Rueda	Camryn	Rueda	SR		
North Carolina	Taelyn Canty	Taelyn	Canty	JR		
North Carolina	Regan McBride	Regan	McBride	JR		
North Carolina	JoJo Valahovic	JoJo	Valahovic	JR		
North Carolina	Hannah Aoki	Hannah	Aoki	SO		
North Carolina	Jillian Fisher	Jillian	Fisher	SO		
North Carolina	Sydney Seabrooks	Sydney	Seabrooks	SO		
North Carolina	Anna Pearl Stanley	Anna Pearl	Stanley	SO		
North Carolina	Sophia Banky	Sophia	Banky	FR		
North Carolina	Katie Cross	Katie	Cross	FR		
North Carolina	Sarah Savisky	Sarah	Savisky	FR		
Northern Illinois	Kiera O'Shea	Kiera	O'Shea	5TH		
Northern Illinois	Jade Golembiewski	Jade	Golembiewski	SR		
Northern Illinois	Ashlie Leage	Ashlie	Leage	SR		
Northern Illinois	Isabella Ross	Isabella	Ross	SR		
Northern Illinois	Dawsyn Sallee	Dawsyn	Sallee	SR		
Northern Illinois	Savannah West	Savannah	West	SR		
Northern Illinois	Audrey Brenner	Audrey	Brenner	JR		
Northern Illinois	Maria King	Maria	King	JR		
Northern Illinois	Drake White	Drake	White	JR		
Northern Illinois	Samantha Bartlett	Samantha	Bartlett	SO		
Northern Illinois	Deziray Boykin	Deziray	Boykin	SO		
Northern Illinois	Makenna Brooks	Makenna	Brooks	SO		
Northern Illinois	Syvanna Navarro	Syvanna	Navarro	SO		
Northern Illinois	Elizabeth Poncin	Elizabeth	Poncin	SO		
Northern Illinois	Avery Riiff	Avery	Riiff	SO		
Northern Illinois	Alanah Wallace	Alanah	Wallace	SO		
Northern Illinois	Antonette Baker	Antonette	Baker	FR		
Northern Illinois	Taylor Chau	Taylor	Chau	FR		
Northern Illinois	Josie Maryschak	Josie	Maryschak	FR		
Northern Illinois	Eva Smith	Eva	Smith	FR		
Ohio State	Samara Buchanan	Samara	Buchanan	SR		
Ohio State	Mary Green	Mary	Green	SR		
Ohio State	Natalie Martin	Natalie	Martin	SR		
Ohio State	Courtney McCann	Courtney	McCann	SR		
Ohio State	Ashton Meuret	Ashton	Meuret	SR		
Ohio State	Maisyn Rader	Maisyn	Rader	SR		
Ohio State	Grace Walker	Grace	Walker	SR		
Ohio State	Sadie Jane Berry	Sadie Jane	Berry	JR		
Ohio State	Janiya Coleman	Janiya	Coleman	JR		
Ohio State	Ja'leigh Lang	Ja'leigh	Lang	JR		
Ohio State	Cameron Smith	Cameron	Smith	JR		
Ohio State	Baylie Belman	Baylie	Belman	SO		
Ohio State	Lillian Jennejohn	Lillian	Jennejohn	SO		
Ohio State	Jaylyn Pomager	Jaylyn	Pomager	SO		
Ohio State	Addison Watson	Addison	Watson	SO		
Ohio State	Paige Alexander	Paige	Alexander	FR		
Ohio State	Oaklie Deputy	Oaklie	Deputy	FR		
Ohio State	Jazlyn Jackson	Jazlyn	Jackson	FR		
Ohio State	Avery Moss	Avery	Moss	FR		
Oklahoma	Aspen Lenczner	Aspen	Lenczner	SR		
Oklahoma	Hannah Scheible	Hannah	Scheible	SR		
Oklahoma	Keira Wells	Keira	Wells	SR		
Oklahoma	Elizabeth Blessey	Elizabeth	Blessey	JR		
Oklahoma	Addison Fatta	Addison	Fatta	JR		
Oklahoma	Elle Mueller	Elle	Mueller	JR		
Oklahoma	Lily Pederson	Lily	Pederson	JR		
Oklahoma	Kelsey Slade	Kelsey	Slade	JR		
Oklahoma	Addisyn Hurley Snow	Addisyn Hurley	Snow	JR		
Oklahoma	Nicole Desmond	Nicole	Desmond	SO		
Oklahoma	Mackenzie Estep	Mackenzie	Estep	SO		
Oklahoma	Ella Murphy	Ella	Murphy	SO		
Oklahoma	Kamila Pawlak	Kamila	Pawlak	SO		
Oklahoma	Blakely Roten	Blakely	Roten	SO		
Oklahoma	Presley Duke	Presley	Duke	FR		
Oklahoma	Sofia Estrada	Sofia	Estrada	FR		
Oklahoma	Madray Johnson	Madray	Johnson	FR		
Oklahoma	Eveylynn Lowe	Eveylynn	Lowe	FR		
Oklahoma	Madeline Simpson	Madeline	Simpson	FR		
Oklahoma	Isabel Stassi	Isabel	Stassi	FR		
Oklahoma	Kendall Torrens	Kendall	Torrens	FR		
Oregon State	Olivia Buckner	Olivia	Buckner	SR		
Oregon State	Taylor DeVries	Taylor	DeVries	SR		
Oregon State	Sophia Esposito	Sophia	Esposito	SR		
Oregon State	Mia Heather	Mia	Heather	SR		
Oregon State	Kyanna Crabb	Kyanna	Crabb	JR		
Oregon State	Guilianna Fiorillo	Guilianna	Fiorillo	JR		
Oregon State	Sophia Kaloudis	Sophia	Kaloudis	JR		
Oregon State	Reina Marchal	Reina	Marchal	JR		
Oregon State	Pau Vargas	Pau	Vargas	JR		
Oregon State	Kaylee Cheek	Kaylee	Cheek	SO		
Oregon State	Camryn Richardson	Camryn	Richardson	SO		
Oregon State	Paloma Spiridonova	Paloma	Spiridonova	SO		
Oregon State	Giavanna Tatone	Giavanna	Tatone	SO		
Oregon State	Sophia Henry	Sophia	Henry	FR		
Oregon State	McKinley James	McKinley	James	FR		
Oregon State	Finley Jenkinson	Finley	Jenkinson	FR		
Oregon State	Jazlene Pickens	Jazlene	Pickens	FR		
Oregon State	Gabby Pierson	Gabby	Pierson	FR		
Penn	Jordan Barrow	Jordan	Barrow	SR		
Penn	Makenna Damhorst	Makenna	Damhorst	SR		
Penn	Sophia Paris	Sophia	Paris	SR		
Penn	Madison Perkins	Madison	Perkins	SR		
Penn	Jackie Tunney	Jackie	Tunney	SR		
Penn	Mimi Fletcher	Mimi	Fletcher	JR		
Penn	Manama Fofana	Manama	Fofana	JR		
Penn	Skylar Goodstadt	Skylar	Goodstadt	JR		
Penn	Maggie Murphy	Maggie	Murphy	JR		
Penn	Tiara Platkin	Tiara	Platkin	JR		
Penn	Luci Toczydlowski	Luci	Toczydlowski	JR		
Penn	Sienna Zuccaro	Sienna	Zuccaro	JR		
Penn	Jessica Drobick	Jessica	Drobick	SO		
Penn	Ava Hooten	Ava	Hooten	SO		
Penn	Ananya Patanakul	Ananya	Patanakul	SO		
Penn	Ruth Whaley	Ruth	Whaley	SO		
Penn	Katie Colbourne	Katie	Colbourne	FR		
Penn	Jordan Eichorn	Jordan	Eichorn	FR		
Penn	Anastasia Malikov	Anastasia	Malikov	FR		
Penn	Paige McAlenney	Paige	McAlenney	FR		
Penn	Gabby Schubert	Gabby	Schubert	FR		
Penn	Janelle Turner	Janelle	Turner	FR		
Penn State	Alyssa Kramer	Alyssa	Kramer	SR		
Penn State	Ashley Maul	Ashley	Maul	SR		
Penn State	Kalea McElligott	Kalea	McElligott	SR		
Penn State	Marisa Fisher	Marisa	Fisher	R-JR		
Penn State	Bella Ferraccio	Bella	Ferraccio	JR		
Penn State	Allison Kaempfer	Allison	Kaempfer	JR		
Penn State	Danielle Latronica	Danielle	Latronica	JR		
Penn State	Elizabeth Leary	Elizabeth	Leary	JR		
Penn State	Bella Misiura	Bella	Misiura	JR		
Penn State	Ellie Monahan	Ellie	Monahan	JR		
Penn State	Kayla Bender	Kayla	Bender	SO		
Penn State	Ava Cash	Ava	Cash	SO		
Penn State	Lizzy Ryan	Lizzy	Ryan	SO		
Penn State	Alexandria Zambrano	Alexandria	Zambrano	SO		
Penn State	Railey Bennett	Railey	Bennett	FR		
Penn State	Keira Lebovitz	Keira	Lebovitz	FR		
Pittsburgh	Ally Lau	Ally	Lau	SR		
Pittsburgh	Emily Todd	Emily	Todd	SR		
Pittsburgh	Camryn Chiu	Camryn	Chiu	JR		
Pittsburgh	Olivia Giunta	Olivia	Giunta	JR		
Pittsburgh	Meika Lee	Meika	Lee	JR		
Pittsburgh	Lila Pileggi	Lila	Pileggi	JR		
Pittsburgh	Madi Bell	Madi	Bell	SO		
Pittsburgh	Layla Bobek	Layla	Bobek	SO		
Pittsburgh	Kenzie Clark	Kenzie	Clark	SO		
Pittsburgh	Makenzie Grant	Makenzie	Grant	SO		
Pittsburgh	Lailah Green	Lailah	Green	SO		
Pittsburgh	Mali Morgan	Mali	Morgan	SO		
Pittsburgh	Darbi Simcox	Darbi	Simcox	SO		
Pittsburgh	Hailey Avellar	Hailey	Avellar	FR		
Pittsburgh	Audrey Dupart	Audrey	Dupart	FR		
Pittsburgh	Ty Taplin	Ty	Taplin	FR		
Pittsburgh	Jada Vergie	Jada	Vergie	FR		
Pittsburgh	Dara Williamson	Dara	Williamson	FR		
Pittsburgh	Bella Woods	Bella	Woods	FR		
Rhode Island College	Madeline Brandt	Madeline	Brandt	SR		*roster not out yet
Rhode Island College	Presley Cuen	Presley	Cuen	SR		*roster not out yet
Rhode Island College	Alexa Graziano	Alexa	Graziano	SR		*roster not out yet
Rhode Island College	Payton Greene	Payton	Greene	SR		*roster not out yet
Rhode Island College	Ivy Jimenez	Ivy	Jimenez	SR		*roster not out yet
Rhode Island College	Molly Pompeii	Molly	Pompeii	SR		*roster not out yet
Rhode Island College	Payton Smith	Payton	Smith	SR		*roster not out yet
Rhode Island College	Dominique Harris	Dominique	Harris	JR		*roster not out yet
Rhode Island College	Elizabeth Hoyos	Elizabeth	Hoyos	JR		*roster not out yet
Rhode Island College	Lilly Hunt	Lilly	Hunt	JR		*roster not out yet
Rhode Island College	Aaliyah Krause	Aaliyah	Krause	JR		*roster not out yet
Rhode Island College	Olivia Melo	Olivia	Melo	JR		*roster not out yet
Rhode Island College	Emily Voss	Emily	Voss	JR		*roster not out yet
Rhode Island College	Carson Ann Whitt	Carson Ann	Whitt	JR		*roster not out yet
Rhode Island College	Mila Beckom	Mila	Beckom	SO		*roster not out yet
Rhode Island College	Lauryn Burns	Lauryn	Burns	SO		*roster not out yet
Rhode Island College	Arden Ficek	Arden	Ficek	SO		*roster not out yet
Rhode Island College	Ella Hutcheons	Ella	Hutcheons	SO		*roster not out yet
Rhode Island College	Kylie Montague	Kylie	Montague	SO		*roster not out yet
Rhode Island College	Ana Pepin	Ana	Pepin	SO		*roster not out yet
Rhode Island College	Sophie Smith	Sophie	Smith	SO		*roster not out yet
Rhode Island College	Jewel Bendorf	Jewel	Bendorf	FR		*roster not out yet
Rutgers	Harmony Webster	Harmony	Webster	5TH		
Rutgers	Olivia DiNovi	Olivia	DiNovi	SR		
Rutgers	Campbell Earley	Campbell	Earley	SR		
Rutgers	Elliot Goldsmith	Elliot	Goldsmith	SR		
Rutgers	Chloe Hammond	Chloe	Hammond	SR		
Rutgers	Matis Rains	Matis	Rains	SR		
Rutgers	Ginger Richards	Ginger	Richards	SR		
Rutgers	Delaney Adrian	Delaney	Adrian	JR		
Rutgers	Rachel Beaulieu	Rachel	Beaulieu	JR		
Rutgers	Lisa Chevaire	Lisa	Chevaire	JR		
Rutgers	Jayda Lewter	Jayda	Lewter	JR		
Rutgers	Reagan Schenkel	Reagan	Schenkel	JR		
Rutgers	Kimberly Shiau	Kimberly	Shiau	JR		
Rutgers	Keeley Smith	Keeley	Smith	JR		
Rutgers	Donna Uhlenberg	Donna	Uhlenberg	JR		
Rutgers	Vivienne Larsen	Vivienne	Larsen	SO		
Rutgers	Abril Toscanini	Abril	Toscanini	SO		
Rutgers	Mariyah Aranbayev	Mariyah	Aranbayev	FR		
Rutgers	Bianca Jackson	Bianca	Jackson	FR		
Rutgers	Sophia Stellato	Sophia	Stellato	FR		
Rutgers	Reese Wilson	Reese	Wilson	FR		
Sacramento State	Rylin Zimmerman	Rylin	Zimmerman	5TH		
Sacramento State	McKenna Carnesi	McKenna	Carnesi	SR		
Sacramento State	Chloe Cohen	Chloe	Cohen	SR		
Sacramento State	Athena Jones	Athena	Jones	SR		
Sacramento State	Jillianne Lastra	Jillianne	Lastra	SR		
Sacramento State	Rose Wilson	Rose	Wilson	SR		
Sacramento State	Kaela Copeland	Kaela	Copeland	JR		
Sacramento State	Kaitlyn Driessen	Kaitlyn	Driessen	JR		
Sacramento State	Lexi Frank	Lexi	Frank	JR		
Sacramento State	Kristin Rolfe	Kristin	Rolfe	JR		
Sacramento State	Cady Gaumont	Cady	Gaumont	SO		
Sacramento State	Kayla Herrera	Kayla	Herrera	SO		
Sacramento State	Katie Rude	Katie	Rude	SO		
Sacramento State	Makayla Townsend	Makayla	Townsend	SO		
Sacramento State	Kinslie Bonner	Kinslie	Bonner	FR		
Sacramento State	Inga Jimenez	Inga	Jimenez	FR		
Sacramento State	Alexis Lee	Alexis	Lee	FR		
Sacramento State	Giselle Milliner	Giselle	Milliner	FR		
Sacramento State	Kya Morin	Kya	Morin	FR		
Sacramento State	Mana Nakao	Mana	Nakao	FR		
San Jose State	Olivia Reardon	Olivia	Reardon	5TH		
San Jose State	Marissa Ashton	Marissa	Ashton	SR		
San Jose State	Annabella Carracosa	Annabella	Carracosa	SR		
San Jose State	Kaylee Larson	Kaylee	Larson	SR		
San Jose State	Mia Nelson	Mia	Nelson	SR		
San Jose State	Ella Power	Ella	Power	SR		
San Jose State	Devyn Valuch	Devyn	Valuch	SR		
San Jose State	Ava East	Ava	East	JR		
San Jose State	Ava Johnson	Ava	Johnson	JR		
San Jose State	Kaviana Jurries	Kaviana	Jurries	JR		
San Jose State	Samantha Macasu	Samantha	Macasu	JR		
San Jose State	Victoria Kisch	Victoria	Kisch	SO		
San Jose State	Sophie Patterson	Sophie	Patterson	SO		
San Jose State	Genesis PeBenito	Genesis	PeBenito	SO		
San Jose State	Meling Esperanza	Meling	Esperanza	FR		
San Jose State	Camdyn Foster	Camdyn	Foster	FR		
San Jose State	McKenzie Matsui	McKenzie	Matsui	FR		
San Jose State	Allanah Portalatin	Allanah	Portalatin	FR		
San Jose State	Sydney Schreiber	Sydney	Schreiber	FR		
San Jose State	Vanessa Stubblefield	Vanessa	Stubblefield	FR		
SCSU	Grace Christensen	Grace	Christensen	SR		
SCSU	Gabriela Dinisoe	Gabriela	Dinisoe	SR		
SCSU	Autumn Everett	Autumn	Everett	SR		
SCSU	Anabella Mills	Anabella	Mills	SR		
SCSU	Kylie Sitty	Kylie	Sitty	SR		
SCSU	Angelina Stanfa	Angelina	Stanfa	SR		
SCSU	Zoe Axell	Zoe	Axell	JR		
SCSU	Haley Fitzgerald	Haley	Fitzgerald	JR		
SCSU	Hannah Fitzgerald	Hannah	Fitzgerald	JR		
SCSU	Kayla Reingold	Kayla	Reingold	JR		
SCSU	Genesis Bosque	Genesis	Bosque	SO		
SCSU	Jayden Dallas	Jayden	Dallas	SO		
SCSU	Hadassah Diggs	Hadassah	Diggs	SO		
SCSU	Kiersten Lewis	Kiersten	Lewis	SO		
SCSU	Gianna Schibi	Gianna	Schibi	SO		
SCSU	Megan Skinner	Megan	Skinner	SO		
SCSU	Madisyn Alemany	Madisyn	Alemany	FR		
SCSU	Sierra Buckman	Sierra	Buckman	FR		
SCSU	Amika Every	Amika	Every	FR		
SCSU	Adayla Morant	Adayla	Morant	FR		
SCSU	Ashlyn Perra	Ashlyn	Perra	FR		
SCSU	Mia Triana	Mia	Triana	FR		
SCSU	Skylar Williams	Skylar	Williams	FR		
SEMO	Ava Johnston	Ava	Johnston	SR		
SEMO	Jaidan Kossuth	Jaidan	Kossuth	SR		
SEMO	Amelia May	Amelia	May	SR		
SEMO	Jordan Napolitano	Jordan	Napolitano	SR		
SEMO	Leah Parton	Leah	Parton	SR		
SEMO	Reese Baker	Reese	Baker	JR		
SEMO	Joselene Hernandez	Joselene	Hernandez	JR		
SEMO	Olivia Heubach	Olivia	Heubach	JR		
SEMO	Gracie Jones	Gracie	Jones	JR		
SEMO	Anna Lee Phillips	Anna Lee	Phillips	JR		
SEMO	Reagan Sams	Reagan	Sams	JR		
SEMO	Kennedy Fisher	Kennedy	Fisher	SO		
SEMO	Emily Sabers	Emily	Sabers	SO		
SEMO	Audra Butler	Audra	Butler	FR		
SEMO	Emily Johnson	Emily	Johnson	FR		
SEMO	Kaitlyn Lemon	Kaitlyn	Lemon	FR		
SEMO	Reese Sams	Reese	Sams	FR		
SEMO	Ari Smith	Ari	Smith	FR		
Simpson College	Annie Angus	Annie	Angus	SR		
Simpson College	Erin Baugh	Erin	Baugh	SR		
Simpson College	Nicola Catchpole	Nicola	Catchpole	SR		
Simpson College	Emma Charles	Emma	Charles	SR		
Simpson College	Abbie Lain	Abbie	Lain	SR		
Simpson College	Kaylee Paige	Kaylee	Paige	SR		
Simpson College	Evalyn Resnick	Evalyn	Resnick	SR		
Simpson College	Liz Sisler	Liz	Sisler	SR		
Simpson College	Emmie Barton	Emmie	Barton	JR		
Simpson College	Alexa Denton	Alexa	Denton	JR		
Simpson College	Olivia Hedary	Olivia	Hedary	JR		
Simpson College	Rebecca Holloway	Rebecca	Holloway	JR		
Simpson College	Rachel Welch	Rachel	Welch	JR		
Simpson College	BraeDee Cason	BraeDee	Cason	SO		
Simpson College	Amelia Milano	Amelia	Milano	SO		
Simpson College	Kendall Pinkelman	Kendall	Pinkelman	SO		
Simpson College	Madelyn Vanderhere	Madelyn	Vanderhere	SO		
Simpson College	Chloe Allinger	Chloe	Allinger	FR		
Simpson College	Emma Bazan	Emma	Bazan	FR		
Simpson College	Ellie Koski	Ellie	Koski	FR		
Simpson College	Alexis Musselman	Alexis	Musselman	FR		
Simpson College	Audrie Serratos	Audrie	Serratos	FR		
Simpson College	Tavia Shay	Tavia	Shay	FR		
Southern Utah	Kayla Pardue	Kayla	Pardue	5TH		
Southern Utah	Brinlee Christensen	Brinlee	Christensen	SR		
Southern Utah	Marisa de Groot	Marisa	de Groot	SR		
Southern Utah	Maria Ferguson	Maria	Ferguson	SR		
Southern Utah	Elliot Harper	Elliot	Harper	SR		
Southern Utah	Mackenzie Kelly	Mackenzie	Kelly	SR		
Southern Utah	Caralia Martinez	Caralia	Martinez	SR		
Southern Utah	Kendall McGuire	Kendall	McGuire	SR		
Southern Utah	Rylee Miller	Rylee	Miller	SR		
Southern Utah	Niya Randolph	Niya	Randolph	SR		
Southern Utah	Alex Routsis	Alex	Routsis	SR		
Southern Utah	Mia Hampton	Mia	Hampton	JR		
Southern Utah	Emma Nipper	Emma	Nipper	JR		
Southern Utah	Mya North	Mya	North	JR		
Southern Utah	Sage Paladino	Sage	Paladino	JR		
Southern Utah	Stella Dairon	Stella	Dairon	SO		
Southern Utah	Berlin Hall	Berlin	Hall	SO		
Southern Utah	Vinciane Le Pen	Vinciane	Le Pen	SO		
Southern Utah	Gillian Durbin	Gillian	Durbin	FR		
Southern Utah	Sienna Fretwell	Sienna	Fretwell	FR		
Southern Utah	Jeslie Jessop	Jeslie	Jessop	FR		
Southern Utah	Harper Knox	Harper	Knox	FR		
Southern Utah	Cally Lichfield	Cally	Lichfield	FR		
Springfield	Brianna Cassin	Brianna	Cassin	5TH		*roster not out yet
Springfield	Claire Geiger	Claire	Geiger	5TH		*roster not out yet
Springfield	Sage Kaplan	Sage	Kaplan	5TH		*roster not out yet
Springfield	Julia Reer	Julia	Reer	5TH		*roster not out yet
Springfield	Stacy Taylor	Stacy	Taylor	5TH		*roster not out yet
Springfield	Scarlette Ayakawa	Scarlette	Ayakawa	SR		*roster not out yet
Springfield	Kora Donley	Kora	Donley	SR		*roster not out yet
Springfield	Elsie Gardiner	Elsie	Gardiner	SR		*roster not out yet
Springfield	Ava Kelley	Ava	Kelley	SR		*roster not out yet
Springfield	Emma Skowronek	Emma	Skowronek	SR		*roster not out yet
Springfield	Brenna Johnson	Brenna	Johnson	JR		*roster not out yet
Springfield	Ella Kent	Ella	Kent	JR		*roster not out yet
Springfield	Paige Rossi	Paige	Rossi	JR		*roster not out yet
Springfield	Leah Spinney	Leah	Spinney	JR		*roster not out yet
Springfield	Abby Walters	Abby	Walters	JR		*roster not out yet
Springfield	Caitlyn Alekshun	Caitlyn	Alekshun	SO		*roster not out yet
Springfield	Olivia Aleman	Olivia	Aleman	SO		*roster not out yet
Springfield	Sydney Bendick	Sydney	Bendick	SO		*roster not out yet
Springfield	Mia Caffrey	Mia	Caffrey	SO		*roster not out yet
Springfield	Delana Davis	Delana	Davis	SO		*roster not out yet
Springfield	Kaitlin Delaney	Kaitlin	Delaney	SO		*roster not out yet
Springfield	Sophie Dunham	Sophie	Dunham	SO		*roster not out yet
Springfield	Taylor Fewins	Taylor	Fewins	SO		*roster not out yet
Springfield	Brooke Ginter	Brooke	Ginter	SO		*roster not out yet
Springfield	Nicolette Giogas	Nicolette	Giogas	SO		*roster not out yet
Springfield	Elizabeth Lehan	Elizabeth	Lehan	SO		*roster not out yet
Springfield	Ava Biazzo	Ava	Biazzo	FR		*roster not out yet
Springfield	Clara Keith	Clara	Keith	FR		*roster not out yet
Springfield	Julia Makuszak	Julia	Makuszak	FR		*roster not out yet
Springfield	Savannah Musso	Savannah	Musso	FR		*roster not out yet
Springfield	Camryn Rader	Camryn	Rader	FR		*roster not out yet
Springfield	Addyson St. Onge	Addyson	St. Onge	FR		*roster not out yet
Stanford	Victoria Cluck	Victoria	Cluck	SR		
Stanford	Temple Landry	Temple	Landry	SR		
Stanford	Sienna Robinson	Sienna	Robinson	SR		
Stanford	Ondine Achampong	Ondine	Achampong	JR		
Stanford	Kendra Chang	Kendra	Chang	JR		
Stanford	Jaime Dugan	Jaime	Dugan	JR		
Stanford	Levi Jung-Ruivivar	Levi	Jung-Ruivivar	JR		
Stanford	Ui Soma	Ui	Soma	JR		
Stanford	Alana Walker	Alana	Walker	JR		
Stanford	Mya Wiley	Mya	Wiley	JR		
Stanford	Ana Barbosu	Ana	Barbosu	SO		
Stanford	Summer Gronski	Summer	Gronski	SO		
Stanford	Maeya Sagna	Maeya	Sagna	SO		
Stanford	Natalie Siljander	Natalie	Siljander	SO		
Stanford	Jennifer Williams	Jennifer	Williams	SO		
Stanford	Sydney Fleming	Sydney	Fleming	FR		
Stanford	Raeya Linton	Raeya	Linton	FR		
Stanford	Alicia Zhou	Alicia	Zhou	FR		
Temple	Hailey Best	Hailey	Best	SR		
Temple	Mariella Brueck	Mariella	Brueck	SR		
Temple	Amelia Budd	Amelia	Budd	SR		
Temple	Payton Monk	Payton	Monk	SR		
Temple	Hannah Weklar	Hannah	Weklar	SR		
Temple	Megan White	Megan	White	SR		
Temple	Robyn Dunne	Robyn	Dunne	JR		
Temple	Harmony Haro	Harmony	Haro	JR		
Temple	Nazstazia-Simone Henry-Jubitana	Nazstazia-Simone	Henry-Jubitana	JR		
Temple	Emma Reathaford	Emma	Reathaford	JR		
Temple	Nikki Rengifo	Nikki	Rengifo	JR		
Temple	Ella Beck	Ella	Beck	SO		
Temple	Anjali Buradagunta	Anjali	Buradagunta	SO		
Temple	Tali Flanigan	Tali	Flanigan	SO		
Temple	Ahnna Kalmes	Ahnna	Kalmes	SO		
Temple	Ava Kelly	Ava	Kelly	SO		
Temple	Ella Soles	Ella	Soles	SO		
Temple	Ava Sutphen	Ava	Sutphen	SO		
Temple	Brooklyn Thomas	Brooklyn	Thomas	SO		
Temple	Kaiya Brown	Kaiya	Brown	FR		
Temple	Ava Cirillo	Ava	Cirillo	FR		
Temple	Rylee Jean-Baptiste	Rylee	Jean-Baptiste	FR		
Temple	Kennedy Smith	Kennedy	Smith	FR		
Temple	Kate Walendzak	Kate	Walendzak	FR		
Texas Woman's	Bailey Bourgeois	Bailey	Bourgeois	SR		
Texas Woman's	Caroline Bowns	Caroline	Bowns	SR		
Texas Woman's	Sophie Hernandez	Sophie	Hernandez	SR		
Texas Woman's	Sophia Isbell	Sophia	Isbell	SR		
Texas Woman's	Kylie Minard	Kylie	Minard	SR		
Texas Woman's	Maddy Murphy	Maddy	Murphy	SR		
Texas Woman's	Sofia Steffan	Sofia	Steffan	SR		
Texas Woman's	Elly Eenhuis	Elly	Eenhuis	JR		
Texas Woman's	Kyleigh Ghanbari	Kyleigh	Ghanbari	JR		
Texas Woman's	Amane' Glenn	Amane'	Glenn	JR		
Texas Woman's	Jordan Loock	Jordan	Loock	JR		
Texas Woman's	Alaina Reid	Alaina	Reid	JR		
Texas Woman's	Bailey Upton	Bailey	Upton	JR		
Texas Woman's	Juliaunna Baker	Juliaunna	Baker	SO		
Texas Woman's	Addi Doan	Addi	Doan	SO		
Texas Woman's	Gabriela Ruseva	Gabriela	Ruseva	SO		
Texas Woman's	Finley Arbolino	Finley	Arbolino	FR		
Texas Woman's	Zinnia Hopkinson	Zinnia	Hopkinson	FR		
Texas Woman's	Taylor Neumann	Taylor	Neumann	FR		
Towson	Cecilia Trotter	Cecilia	Trotter	5TH		
Towson	Hayden Gough	Hayden	Gough	SR		
Towson	Brissa Portillo	Brissa	Portillo	SR		
Towson	Kennedy Brown	Kennedy	Brown	JR		
Towson	Ava Harper	Ava	Harper	JR		
Towson	Faye Rodio	Faye	Rodio	JR		
Towson	Piper Slocum	Piper	Slocum	JR		
Towson	Reese Toland	Reese	Toland	JR		
Towson	Madison Draser	Madison	Draser	SO		
Towson	Jocelyn Lannon	Jocelyn	Lannon	SO		
Towson	Natalie Lindgren	Natalie	Lindgren	SO		
Towson	Alison Ritch	Alison	Ritch	SO		
Towson	Keira Anastasi	Keira	Anastasi	FR		
Towson	Brianna Bordalo	Brianna	Bordalo	FR		
Towson	Siena Commodari	Siena	Commodari	FR		
Towson	Charlotte Holmberg	Charlotte	Holmberg	FR		
Towson	Laynie Lee	Laynie	Lee	FR		
Towson	Ava Pizzi	Ava	Pizzi	FR		
Towson	Sydney Schultz	Sydney	Schultz	FR		
Towson	Kyndall Smith	Kyndall	Smith	FR		
UC Davis	Adia Friesen	Adia	Friesen	SR		
UC Davis	Alana Kim	Alana	Kim	SR		
UC Davis	Ayumi Oshiro	Ayumi	Oshiro	SR		
UC Davis	Jadyn Wakita	Jadyn	Wakita	SR		
UC Davis	Cady Chiu	Cady	Chiu	JR		
UC Davis	McKenna Knecht	McKenna	Knecht	JR		
UC Davis	Avery Marshall	Avery	Marshall	JR		
UC Davis	Sophia Pujols	Sophia	Pujols	JR		
UC Davis	Avah Reichow	Avah	Reichow	JR		
UC Davis	Eleanor Wyly	Eleanor	Wyly	JR		
UC Davis	Molly Osborne	Molly	Osborne	SO		
UC Davis	Selena Pappas	Selena	Pappas	SO		
UC Davis	Devyn Robinson	Devyn	Robinson	SO		
UC Davis	Jillian Arangorin	Jillian	Arangorin	FR		
UC Davis	Karina Au	Karina	Au	FR		
UC Davis	Ava Franco	Ava	Franco	FR		
UC Davis	Chloe Segimoto	Chloe	Segimoto	FR		
UC Davis	Stella Unger	Stella	Unger	FR		
UC Davis	Sophia Yatsko	Sophia	Yatsko	FR		
UCLA	Alilah Alvarado	Alilah	Alvarado	SR		
UCLA	Sydney Barros	Sydney	Barros	SR		
UCLA	Katelyn Rosen	Katelyn	Rosen	SR		
UCLA	Sasha Fujisaka	Sasha	Fujisaka	JR		
UCLA	Bronwyn Hoffman	Bronwyn	Hoffman	JR		
UCLA	Riley Jenkins	Riley	Jenkins	JR		
UCLA	Macy McGowan	Macy	McGowan	JR		
UCLA	Mika Webster-Longin	Mika	Webster-Longin	JR		
UCLA	Ava Callahan	Ava	Callahan	SO		
UCLA	Jordis Eichman	Jordis	Eichman	SO		
UCLA	Kai Mattei	Kai	Mattei	SO		
UCLA	Nola Matthews	Nola	Matthews	SO		
UCLA	Ashlee Sullivan	Ashlee	Sullivan	SO		
UCLA	Tiana Sumanasekera	Tiana	Sumanasekera	SO		
UCLA	Brooke Katz	Brooke	Katz	FR		
UCLA	Zoey Molomo	Zoey	Molomo	FR		
UCLA	Michelle Pineda	Michelle	Pineda	FR		
UCLA	Jolyn Sicat Valeros	Jolyn	Sicat Valeros	FR		
UCLA	Taz Stewart	Taz	Stewart	FR		Maddie Stewart
UCLA	Cami Tassone	Cami	Tassone	FR		
Ursinus	Lauren Coleman	Lauren	Coleman	SR		*roster not out yet
Ursinus	Arianna Ellis	Arianna	Ellis	SR		*roster not out yet
Ursinus	Erin Roe	Erin	Roe	SR		*roster not out yet
Ursinus	LeeLee Sanders	LeeLee	Sanders	SR		*roster not out yet
Ursinus	Lucy Warburton	Lucy	Warburton	SR		*roster not out yet
Ursinus	Michaela Duffy	Michaela	Duffy	JR		*roster not out yet
Ursinus	Belle Bentman	Belle	Bentman	SO		*roster not out yet
Ursinus	Giselle Boivin	Giselle	Boivin	SO		*roster not out yet
Ursinus	Josie Burton	Josie	Burton	SO		*roster not out yet
Ursinus	Lily Stewart	Lily	Stewart	SO		*roster not out yet
Ursinus	Elizabeth Toppi	Elizabeth	Toppi	SO		*roster not out yet
Ursinus	Geneva Watson	Geneva	Watson	SO		*roster not out yet
Ursinus	Carolyn Eyer	Carolyn	Eyer	FR		*roster not out yet
Ursinus	Abigail Fields	Abigail	Fields	FR		*roster not out yet
Ursinus	Taylor Holcomb	Taylor	Holcomb	FR		*roster not out yet
Ursinus	Aleah Wickard	Aleah	Wickard	FR		*roster not out yet
Utah	Lilly Tubbs	Lilly	Tubbs	5TH		
Utah	Arielle Ward	Arielle	Ward	5TH		
Utah	Elizabeth Gantner	Elizabeth	Gantner	SR		
Utah	Camie Winger	Camie	Winger	SR		
Utah	Ella Zirbes	Ella	Zirbes	SR		
Utah	Zoe Johnson	Zoe	Johnson	JR		
Utah	Avery Neff	Avery	Neff	JR		
Utah	Clara Raposo	Clara	Raposo	JR		
Utah	Poppy-Grace Stickler	Poppy-Grace	Stickler	JR		
Utah	Norah Christian	Norah	Christian	SO		
Utah	Sage Curtis	Sage	Curtis	SO		
Utah	Abbi Ryssman	Abbi	Ryssman	SO		
Utah	Bailey Stroud	Bailey	Stroud	SO		
Utah	Leonie Gervais	Leonie	Gervais	FR		
Utah	Ayla Miller	Ayla	Miller	FR		
Utah State	Sydney Jelen	Sydney	Jelen	SR		
Utah State	Lauren O'Brochta	Lauren	O'Brochta	SR		
Utah State	Isabella Vater	Isabella	Vater	SR		
Utah State	Mya Witte	Mya	Witte	SR		
Utah State	Hattie Wright	Hattie	Wright	SR		
Utah State	Kaylie Medrano	Kaylie	Medrano	JR		
Utah State	Olivia Orengo	Olivia	Orengo	JR		
Utah State	Lundyn Van der Toolen	Lundyn	Van der Toolen	JR		
Utah State	Anabelle Dewey	Anabelle	Dewey	SO		
Utah State	Mara Gruber	Mara	Gruber	SO		
Utah State	Brylea Johnson	Brylea	Johnson	SO		
Utah State	Charley Laufer	Charley	Laufer	SO		
Utah State	Alianna Valdez	Alianna	Valdez	SO		
Utah State	Sienna Yelle	Sienna	Yelle	SO		
Utah State	Leighton Didier	Leighton	Didier	FR		
Utah State	Leona Gentien	Leona	Gentien	FR		
Utah State	Julia Gothers	Julia	Gothers	FR		
Utah State	Stella Guth	Stella	Guth	FR		
Utica	Olivia Fragala	Olivia	Fragala	5TH		*roster not out yet
Utica	Camille Lindley	Camille	Lindley	5TH		*roster not out yet
Utica	Haley Miller	Haley	Miller	5TH		*roster not out yet
Utica	Grace Marra	Grace	Marra	SR		*roster not out yet
Utica	Ryli McGorry	Ryli	McGorry	SR		*roster not out yet
Utica	Angelina Merulla	Angelina	Merulla	SR		*roster not out yet
Utica	Ainsley Pinckard	Ainsley	Pinckard	SR		*roster not out yet
Utica	Olivia Rosen	Olivia	Rosen	SR		*roster not out yet
Utica	Christina Troche	Christina	Troche	SR		*roster not out yet
Utica	Joscelyn Wabick	Joscelyn	Wabick	SR		*roster not out yet
Utica	Adisson Ferri	Adisson	Ferri	JR		*roster not out yet
Utica	Alyssa Langston	Alyssa	Langston	JR		*roster not out yet
Utica	Kourtney Pierce	Kourtney	Pierce	JR		*roster not out yet
Utica	Emily Plone	Emily	Plone	JR		*roster not out yet
Utica	Madison Villani	Madison	Villani	JR		*roster not out yet
Utica	Lexi Bregande	Lexi	Bregande	SO		*roster not out yet
Utica	Reese Campbell	Reese	Campbell	SO		*roster not out yet
Utica	Alisya Dorman	Alisya	Dorman	SO		*roster not out yet
Utica	Lola Kiesel	Lola	Kiesel	SO		*roster not out yet
Utica	Ellie Ott	Ellie	Ott	SO		*roster not out yet
Utica	Hannah Radcliff	Hannah	Radcliff	SO		*roster not out yet
Utica	Claire Rieder	Claire	Rieder	SO		*roster not out yet
Utica	Ayla Albon	Ayla	Albon	FR		*roster not out yet
Utica	Emily Beyer	Emily	Beyer	FR		*roster not out yet
Utica	Bayla Goldberg	Bayla	Goldberg	FR		*roster not out yet
Utica	Ruby Hill	Ruby	Hill	FR		*roster not out yet
Utica	Abby Mack	Abby	Mack	FR		*roster not out yet
UW-Eau Claire	Cadence Cordova	Cadence	Cordova	SR		
UW-Eau Claire	Madison Daly	Madison	Daly	SR		
UW-Eau Claire	Amy Fridley	Amy	Fridley	SR		
UW-Eau Claire	Eszter Klein	Eszter	Klein	SR		
UW-Eau Claire	Emily Leese	Emily	Leese	SR		
UW-Eau Claire	Hareet Gehlon	Hareet	Gehlon	JR		
UW-Eau Claire	Grace Gerster	Grace	Gerster	JR		
UW-Eau Claire	Emily Herrera	Emily	Herrera	JR		
UW-Eau Claire	Haylie Hinckley	Haylie	Hinckley	JR		
UW-Eau Claire	Ella Montgomery	Ella	Montgomery	JR		
UW-Eau Claire	Hanna Riha	Hanna	Riha	JR		
UW-Eau Claire	Haley Zampella	Haley	Zampella	JR		
UW-Eau Claire	Kamryn Andrade	Kamryn	Andrade	SO		
UW-Eau Claire	Jozie Armos	Jozie	Armos	SO		
UW-Eau Claire	Abigail Berens	Abigail	Berens	SO		
UW-Eau Claire	Aliana DeSarno	Aliana	DeSarno	SO		
UW-Eau Claire	Jaida Fredrich	Jaida	Fredrich	SO		
UW-Eau Claire	Kinley Rose	Kinley	Rose	SO		
UW-Eau Claire	Sky Skipper	Sky	Skipper	SO		
UW-Eau Claire	Charlize Beth	Charlize	Beth	FR		
UW-Eau Claire	Lexie Ede	Lexie	Ede	FR		
UW-Eau Claire	Sophia Hall	Sophia	Hall	FR		
UW-Eau Claire	Claira Ladlie	Claira	Ladlie	FR		
UW-Eau Claire	Violet Wong	Violet	Wong	FR		
UW-La Crosse	Sarah Best	Sarah	Best	SR		
UW-La Crosse	Paige Breckwoldt	Paige	Breckwoldt	SR		
UW-La Crosse	Raina Christenson	Raina	Christenson	SR		
UW-La Crosse	Elizabeth Janssen	Elizabeth	Janssen	SR		
UW-La Crosse	Lauren Main	Lauren	Main	SR		
UW-La Crosse	Claire Robbins	Claire	Robbins	SR		
UW-La Crosse	Lucy Warren	Lucy	Warren	SR		
UW-La Crosse	Grace Edwards	Grace	Edwards	JR		
UW-La Crosse	Madalyn McCormick	Madalyn	McCormick	JR		
UW-La Crosse	Ava Sitek	Ava	Sitek	JR		
UW-La Crosse	Adeline Snyder	Adeline	Snyder	JR		
UW-La Crosse	Lainey Vogt	Lainey	Vogt	JR		
UW-La Crosse	Ashley Dalton	Ashley	Dalton	SO		
UW-La Crosse	Azia Hawkins	Azia	Hawkins	SO		
UW-La Crosse	Ava Kasprzycki	Ava	Kasprzycki	SO		
UW-La Crosse	Cobi Powell	Cobi	Powell	SO		
UW-La Crosse	Marisa Stewart	Marisa	Stewart	SO		
UW-La Crosse	Maya Zoucha	Maya	Zoucha	SO		
UW-La Crosse	Sophia Berger	Sophia	Berger	FR		
UW-La Crosse	Elyse Bodtker	Elyse	Bodtker	FR		
UW-La Crosse	Makenzie Morrison	Makenzie	Morrison	FR		
UW-La Crosse	Meg Sexton	Meg	Sexton	FR		
UW-La Crosse	Lily Thomson	Lily	Thomson	FR		
UW-La Crosse	Ella Zeiher	Ella	Zeiher	FR		
UW-Oshkosh	Kasha Muraski	Kasha	Muraski	SR		
UW-Oshkosh	Mia Passarella	Mia	Passarella	SR		
UW-Oshkosh	Jay Ratkowski	Jay	Ratkowski	SR		
UW-Oshkosh	Emma Steele	Emma	Steele	SR		
UW-Oshkosh	Hadley Bretschneider	Hadley	Bretschneider	JR		
UW-Oshkosh	Averie Evans	Averie	Evans	JR		
UW-Oshkosh	Kristina Jakubiak	Kristina	Jakubiak	JR		
UW-Oshkosh	Mary Lloyd	Mary	Lloyd	JR		
UW-Oshkosh	Clare Peeples	Clare	Peeples	JR		
UW-Oshkosh	Jurnee Warkentien	Jurnee	Warkentien	JR		
UW-Oshkosh	Brylie Chamness	Brylie	Chamness	SO		
UW-Oshkosh	Samantha Dorrity	Samantha	Dorrity	SO		
UW-Oshkosh	Ome Ellis	Ome	Ellis	SO		
UW-Oshkosh	Talynn-Rae Gallegos	Talynn-Rae	Gallegos	SO		
UW-Oshkosh	Hannah Hughes	Hannah	Hughes	SO		
UW-Oshkosh	Kris Phillips	Kris	Phillips	SO		
UW-Oshkosh	Samantha Streeter	Samantha	Streeter	SO		
UW-Oshkosh	Katelyn Bjork	Katelyn	Bjork	FR		
UW-Oshkosh	M'Kilah Jones	M'Kilah	Jones	FR		
UW-Oshkosh	Isabella Nazario	Isabella	Nazario	FR		
UW-Oshkosh	Karastyna Sokolowski	Karastyna	Sokolowski	FR		
UW-Stout	Kendra Henige	Kendra	Henige	SR		
UW-Stout	Cassidy Lennard	Cassidy	Lennard	SR		
UW-Stout	Taylar Schaefer	Taylar	Schaefer	SR		
UW-Stout	Jamie Beatty	Jamie	Beatty	JR		
UW-Stout	Jaidyn Carroll	Jaidyn	Carroll	JR		
UW-Stout	Grace Deis	Grace	Deis	JR		*transfer not yet on roster
UW-Stout	Kaylie Kassing	Kaylie	Kassing	JR		
UW-Stout	Cora Cardellino	Cora	Cardellino	SO		
UW-Stout	Holly Carter	Holly	Carter	SO		
UW-Stout	Claire Donahue	Claire	Donahue	SO		
UW-Stout	Aisha Gutierrez	Aisha	Gutierrez	SO		
UW-Stout	Katelyn Jossie	Katelyn	Jossie	SO		
UW-Stout	Julia Rhoades	Julia	Rhoades	SO		
UW-Stout	Maggie Ryan	Maggie	Ryan	SO		
UW-Stout	Reesi Williams	Reesi	Williams	SO		
UW-Stout	Isabelle Berens	Isabelle	Berens	FR		
UW-Stout	Tayla Bryan	Tayla	Bryan	FR		
UW-Stout	Silvanie Jakab	Silvanie	Jakab	FR		
UW-Stout	Isabella Tartt	Isabella	Tartt	FR		
UW-Stout	Sophia Uddin	Sophia	Uddin	FR		
UW-Stout	Makena Wojahn	Makena	Wojahn	FR		
UW-Whitewater	Ashnaya Gupta	Ashnaya	Gupta	SR		*roster not out yet
UW-Whitewater	Farrah Hutcheson	Farrah	Hutcheson	SR		*roster not out yet
UW-Whitewater	Paige Magel	Paige	Magel	SR		*roster not out yet
UW-Whitewater	Carleigh Moore	Carleigh	Moore	SR		*roster not out yet
UW-Whitewater	Ava Pesch	Ava	Pesch	SR		*roster not out yet
UW-Whitewater	Abby Geneau	Abby	Geneau	JR		*roster not out yet
UW-Whitewater	Ariana Goodwin	Ariana	Goodwin	JR		*roster not out yet
UW-Whitewater	Megan Gorney	Megan	Gorney	JR		*roster not out yet
UW-Whitewater	Maliyah Pound	Maliyah	Pound	JR		*roster not out yet
UW-Whitewater	Sofia Spadafora	Sofia	Spadafora	JR		*roster not out yet
UW-Whitewater	Kristen Swiebocki	Kristen	Swiebocki	JR		*roster not out yet
UW-Whitewater	Avery Friend	Avery	Friend	SO		*roster not out yet
UW-Whitewater	Caroline Haynes	Caroline	Haynes	SO		*roster not out yet
UW-Whitewater	Lindsey Hollifield	Lindsey	Hollifield	SO		*roster not out yet
UW-Whitewater	Juliette Rider	Juliette	Rider	SO		*roster not out yet
UW-Whitewater	Fabiana Sadun	Fabiana	Sadun	SO		*roster not out yet
UW-Whitewater	Caroline Saenz	Caroline	Saenz	SO		*roster not out yet
UW-Whitewater	Siena Vavala	Siena	Vavala	SO		*roster not out yet
UW-Whitewater	Trinity Ambruso	Trinity	Ambruso	FR		*roster not out yet
UW-Whitewater	Avery Azzopardi	Avery	Azzopardi	FR		*roster not out yet
UW-Whitewater	Siena Chermak	Siena	Chermak	FR		*roster not out yet
UW-Whitewater	Sophia D'Amato	Sophia	D'Amato	FR		*roster not out yet
UW-Whitewater	Reese Genet	Reese	Genet	FR		*roster not out yet
UW-Whitewater	Emma Moniza	Emma	Moniza	FR		*roster not out yet
UW-Whitewater	Samantha Pendleton	Samantha	Pendleton	FR		*roster not out yet
UW-Whitewater	Joie Sandler	Joie	Sandler	FR		*roster not out yet
UW-Whitewater	Sosie Stewart	Sosie	Stewart	FR		*roster not out yet
Washington	Emma Schrady	Emma	Schrady	5TH		
Washington	Jada Beswick	Jada	Beswick	SR		
Washington	Kira Bolden	Kira	Bolden	SR		
Washington	Chelsea Hallinan	Chelsea	Hallinan	SR		
Washington	Kristin Lin	Kristin	Lin	SR		
Washington	Mary McDonough	Mary	McDonough	SR		
Washington	Lex Mouyenga	Lex	Mouyenga	JR		
Washington	Jessica Reith	Jessica	Reith	JR		
Washington	Elena Brian	Elena	Brian	SO		
Washington	Evelyn DeYoung	Evelyn	DeYoung	SO		
Washington	Haley Fichiera	Haley	Fichiera	SO		
Washington	Charlotte Gray	Charlotte	Gray	SO		
Washington	Lydia Rak	Lydia	Rak	SO		
Washington	Jessica Schaffer	Jessica	Schaffer	SO		
Washington	Hayden Anderton	Hayden	Anderton	FR		
Washington	Andie Buzanis	Andie	Buzanis	FR		
Washington	Olivia Choi	Olivia	Choi	FR		
Washington	Ava NovoGradac	Ava	NovoGradac	FR		
West Chester	Anna Lacey	Anna	Lacey	5TH		
West Chester	Melina Ringas	Melina	Ringas	5TH		
West Chester	Corinne Gruber	Corinne	Gruber	SR		
West Chester	Lianna Schultz	Lianna	Schultz	SR		
West Chester	Hannah Shelton	Hannah	Shelton	SR		
West Chester	Lydia Stoner	Lydia	Stoner	SR		
West Chester	Rylee Harada	Rylee	Harada	JR		
West Chester	Catherine Keener	Catherine	Keener	JR		
West Chester	Emma Grace Kelly	Emma Grace	Kelly	JR		
West Chester	Tatum McGuinn	Tatum	McGuinn	JR		
West Chester	Ava Griffith	Ava	Griffith	SO		
West Chester	Jaslyn McComeskey	Jaslyn	McComeskey	SO		
West Chester	Madelyn McCullough	Madelyn	McCullough	SO		
West Chester	Grace McNamara	Grace	McNamara	SO		
West Chester	Gianna Smith	Gianna	Smith	SO		
West Chester	Alyson Sobczak	Alyson	Sobczak	SO		
West Chester	Katelynne Tatum	Katelynne	Tatum	SO		
West Chester	Ziyan Williams	Ziyan	Williams	SO		
West Chester	Kelsi Delozier	Kelsi	Delozier	FR		
West Chester	Lila Folmar	Lila	Folmar	FR		
West Chester	Nayah Hahn	Nayah	Hahn	FR		
West Chester	Caitlin Patton	Caitlin	Patton	FR		
West Chester	Avri Ramos	Avri	Ramos	FR		
West Virginia	Carlee Nelson	Carlee	Nelson	5TH		
West Virginia	Kaylei Adams	Kaylei	Adams	SR		
West Virginia	Julia Brown	Julia	Brown	SR		
West Virginia	Jurnee Lane	Jurnee	Lane	SR		
West Virginia	Amber Lowe	Amber	Lowe	SR		
West Virginia	Jayden McDonnell	Jayden	McDonnell	SR		
West Virginia	Karleigh DiCello	Karleigh	DiCello	JR		
West Virginia	Sophia Rice	Sophia	Rice	JR		
West Virginia	Kaelyn Skeel	Kaelyn	Skeel	JR		
West Virginia	Emerson Smith	Emerson	Smith	JR		
West Virginia	Taylor Tuohy	Taylor	Tuohy	JR		
West Virginia	Eden Webster	Eden	Webster	JR		
West Virginia	Haley Mendoza	Haley	Mendoza	SO		
West Virginia	Auden Pederson	Auden	Pederson	SO		
West Virginia	Kayla Smith	Kayla	Smith	SO		
West Virginia	Aubriana Alderete	Aubriana	Alderete	FR		
West Virginia	Isabella Beach	Isabella	Beach	FR		
West Virginia	Zaara Burnett	Zaara	Burnett	FR		
West Virginia	Allie Howell	Allie	Howell	FR		
West Virginia	McKenzie Morris	McKenzie	Morris	FR		
West Virginia	Dru Thames	Dru	Thames	FR		
Western Michigan	Mikayla Brown	Mikayla	Brown	SR		
Western Michigan	Brooke Gelesko	Brooke	Gelesko	SR		
Western Michigan	Julie Korfhage	Julie	Korfhage	SR		
Western Michigan	Hannah Milton	Hannah	Milton	SR		
Western Michigan	Kate Parks	Kate	Parks	SR		
Western Michigan	Reese Samuelson	Reese	Samuelson	SR		
Western Michigan	Kennedy Cooper	Kennedy	Cooper	JR		
Western Michigan	Reilan Garvey	Reilan	Garvey	JR		
Western Michigan	Aliyah Kelly	Aliyah	Kelly	JR		
Western Michigan	Tricia Mills	Tricia	Mills	JR		
Western Michigan	Kyler Webster	Kyler	Webster	JR		
Western Michigan	Isabella Ciolfi	Isabella	Ciolfi	SO		
Western Michigan	Breanna Ford	Breanna	Ford	SO		
Western Michigan	Casey Mooney	Casey	Mooney	SO		
Western Michigan	Amy Robins	Amy	Robins	SO		
Western Michigan	Molly Sabin	Molly	Sabin	SO		
Western Michigan	Olivia Sabin	Olivia	Sabin	SO		
Western Michigan	Linda Uro	Linda	Uro	SO		
Western Michigan	Danica Signarowski	Danica	Signarowski	FR		
Western Michigan	Mallory Simon	Mallory	Simon	FR		
Wilberforce	Jaidyn Bryant	Jaidyn	Bryant	SR		
Wilberforce	Danielle Johnson	Danielle	Johnson	SR		
Wilberforce	Sydney Smith	Sydney	Smith	SR		
Wilberforce	Mikayla Clements	Mikayla	Clements	JR		
Wilberforce	Promise Jean-Marie	Promise	Jean-Marie	JR		
Wilberforce	Madison Kelly	Madison	Kelly	JR		
Wilberforce	Sadara Mayhorn	Sadara	Mayhorn	JR		
Wilberforce	Saniah Smith	Saniah	Smith	JR		
Wilberforce	Makiyah Davis	Makiyah	Davis	SO		
Wilberforce	Carli Finkley	Carli	Finkley	SO		
Wilberforce	Kaleigh Garner	Kaleigh	Garner	SO		
Wilberforce	Myca Kelly	Myca	Kelly	SO		
Wilberforce	Zariyah Butler	Zariyah	Butler	FR		
Wilberforce	Angelina Hale	Angelina	Hale	FR		
Wilberforce	Sydney Johnson	Sydney	Johnson	FR		
Wilberforce	Kennedy Lyerly	Kennedy	Lyerly	FR		
Wilberforce	Arianna Martin	Arianna	Martin	FR		
Wilberforce	Layla Walker	Layla	Walker	FR		
William & Mary	Samantha Burd	Samantha	Burd	SR		
William & Mary	Melanie Faulkner	Melanie	Faulkner	SR		
William & Mary	Madeline Frazier	Madeline	Frazier	SR		
William & Mary	Olivia Mile	Olivia	Mile	SR		
William & Mary	Summer Penzi	Summer	Penzi	SR		
William & Mary	Melissa Gao	Melissa	Gao	JR		
William & Mary	Ella Isley	Ella	Isley	JR		
William & Mary	Ashley Ruedy	Ashley	Ruedy	JR		
William & Mary	Sally Wood	Sally	Wood	JR		
William & Mary	Jasmine Hou	Jasmine	Hou	SO		
William & Mary	McKenna Mullins	McKenna	Mullins	SO		
William & Mary	Addison Pabellon	Addison	Pabellon	SO		
William & Mary	Kate Peebles	Kate	Peebles	SO		
William & Mary	Sophia Summers	Sophia	Summers	SO		
William & Mary	Kendall Anderson	Kendall	Anderson	FR		
William & Mary	Nora Bailey	Nora	Bailey	FR		
William & Mary	Mikayla Hirsch	Mikayla	Hirsch	FR		
William & Mary	Mei Li Ho	Mei Li	Ho	FR		
William & Mary	Elizabeth Vigil	Elizabeth	Vigil	FR		
Winona State	Alyssa Crisp	Alyssa	Crisp	SR		
Winona State	Madysen Diskerud	Madysen	Diskerud	SR		
Winona State	Kaelyn Duman	Kaelyn	Duman	SR		
Winona State	Reagan Kelley	Reagan	Kelley	SR		
Winona State	Taylor Magierka	Taylor	Magierka	SR		
Winona State	Aspen Peters	Aspen	Peters	SR		
Winona State	Ella Denno	Ella	Denno	JR		
Winona State	Irene Kearney	Irene	Kearney	JR		
Winona State	Gabby Kraft	Gabby	Kraft	JR		
Winona State	Madison Reiner	Madison	Reiner	JR		
Winona State	Lynley Welshenbaugh	Lynley	Welshenbaugh	JR		
Winona State	Molly Amrhein	Molly	Amrhein	SO		
Winona State	Ava Bruegger	Ava	Bruegger	SO		
Winona State	Harper Hamilton	Harper	Hamilton	SO		
Winona State	Sienna Heizer	Sienna	Heizer	SO		
Winona State	Ashley-Elizabeth Lynch	Ashley-Elizabeth	Lynch	SO		
Winona State	Frankie Jo MacAskill	Frankie Jo	MacAskill	SO		
Winona State	Liana Tine	Liana	Tine	SO		
Winona State	Ashlyn Walters	Ashlyn	Walters	SO		
Winona State	Addison Ward	Addison	Ward	SO		
Winona State	Sophia Caliendo	Sophia	Caliendo	FR		
Winona State	Selena Gonzales	Selena	Gonzales	FR		
Winona State	Maria Hagen	Maria	Hagen	FR		
Winona State	Grace Johnson	Grace	Johnson	FR		
Winona State	Sophie Moon	Sophie	Moon	FR		
Winona State	Makenna Muras	Makenna	Muras	FR		
Winona State	Kalliopie Snider	Kalliopie	Snider	FR		
Yale	Chloe DeJoy	Chloe	DeJoy	SR		
Yale	Lauren Luu	Lauren	Luu	SR		
Yale	Ella Tashjian	Ella	Tashjian	SR		
Yale	Lauren Burt	Lauren	Burt	JR		
Yale	Allie Forbes	Allie	Forbes	JR		
Yale	Ellie Kearns	Ellie	Kearns	JR		
Yale	Hailey Kriz	Hailey	Kriz	JR		
Yale	Charlotte Zaun	Charlotte	Zaun	JR		
Yale	Annie Bilbe	Annie	Bilbe	SO		
Yale	Ella Hargreaves	Ella	Hargreaves	SO		
Yale	Eva Rosenberg	Eva	Rosenberg	SO		
Yale	Ashley Stafford	Ashley	Stafford	SO		
Yale	Taylor Adair	Taylor	Adair	FR		
Yale	Emmy Casselman	Emmy	Casselman	FR		
Yale	Olivia Norris	Olivia	Norris	FR		
Yale	Sadie Witten	Sadie	Witten	FR		
Yale	Makayla Zhou	Makayla	Zhou	FR		
Uncommitted	Abbey Hodgson	Abbey	Hodgson	FR		
Uncommitted	Abigail Martin	Abigail	Martin	FR		
Uncommitted	Addison Amaya	Addison	Amaya	FR		
Uncommitted	Aditi Chinmay	Aditi	Chinmay	FR		
Uncommitted	Alethea Klopper	Alethea	Klopper	FR		
Uncommitted	Alexandra Marsden	Alexandra	Marsden	FR		
Uncommitted	Alexis Kemper	Alexis	Kemper	FR		
Uncommitted	Alexis Myers	Alexis	Myers	FR		
Uncommitted	Allison Walton	Allison	Walton	FR		Tennesse
Uncommitted	Alyssa Bermudez	Alyssa	Bermudez	FR		
Uncommitted	Alyssa Yazinski	Alyssa	Yazinski	FR		Auburn, no gym
Uncommitted	Amelia Harrington	Amelia	Harrington	FR		
Uncommitted	Amy St. Laurent	Amy	St. Laurent	FR		UNCW
Uncommitted	Angelina Ayad	Angelina	Ayad	FR		ET A&M
Uncommitted	Angelina Polegato	Angelina	Polegato	FR		
Uncommitted	Annais Ornella Kamanga	Annais Ornella	Kamanga	FR		
Uncommitted	Annie Lin	Annie	Lin	FR		
Uncommitted	Ariah Reeves	Ariah	Reeves	FR		ASU, no gym
Uncommitted	Ashley Pinkstaff	Ashley	Pinkstaff	FR		Baylor Acro
Uncommitted	Asia Reid	Asia	Reid	FR		
Uncommitted	Aubriana Constantakis	Aubriana	Constantakis	FR		Duquesne Acro
Uncommitted	Autumn Sobotka	Autumn	Sobotka	FR		Iona Acro
Uncommitted	Ava Baumhover	Ava	Baumhover	FR		Mizzou, no gym
Uncommitted	Ayrabella Murray	Ayrabella	Murray	FR		GSU
Uncommitted	Azure Evans	Azure	Evans	FR		Arizona, no gym
Uncommitted	Beatriz Correia	Beatriz	Correia	FR		
Uncommitted	Braelyn Douglas	Braelyn	Douglas	FR		
Uncommitted	Brianna Diaz	Brianna	Diaz	FR		
Uncommitted	Brooke Spencer	Brooke	Spencer	FR		Drake
Uncommitted	Brooklyn Couto	Brooklyn	Couto	FR		UofG
Uncommitted	Brynn Bayoneta	Brynn	Bayoneta	FR		2027 SacState
Uncommitted	Camille Rindlisbacher	Camille	Rindlisbacher	FR		
Uncommitted	Caris Carr	Caris	Carr	FR		Alabama, no gym
Uncommitted	Cashlin Hood	Cashlin	Hood	FR		
Uncommitted	Celeste Harris	Celeste	Harris	FR		
Uncommitted	Ciara Aulbrook	Ciara	Aulbrook	FR		
Uncommitted	Cristella Brunetti-Burns	Cristella	Brunetti-Burns	FR		
Uncommitted	Daelin Diaz-Luong	Daelin	Diaz-Luong			
Uncommitted	Danica Rems	Danica	Rems	FR		2027
Uncommitted	Dayana Nataren	Dayana	Nataren	FR		
Uncommitted	Eden Brenner	Eden	Brenner	FR		GW Dive
Uncommitted	Ella Trevino	Ella	Trevino	FR		BYU, no gym
Uncommitted	Ella Walker	Ella	Walker	FR		
Uncommitted	Elsa Brisebois	Elsa	Brisebois	FR		Western
Uncommitted	Emma Burns	Emma	Burns	FR		
Uncommitted	Emma Crocker	Emma	Crocker	FR		Alabama, no gym
Uncommitted	Emma Ivey	Emma	Ivey	FR		Jasper Acro
Uncommitted	Emma List	Emma	List	FR		Dal
Uncommitted	Emma Orr	Emma	Orr	FR		
Uncommitted	Erika Guindel	Erika	Guindel	FR		
Uncommitted	Francesca Gowland	Francesca	Gowland	FR		
Uncommitted	Gabbie Howard	Gabbie	Howard	FR		Lander Acro
Uncommitted	Gabby Graniero	Gabby	Graniero	FR		St. Thomas Acro
Uncommitted	Gaby Salazar	Gaby	Salazar	FR		
Uncommitted	Grace Desing	Grace	Desing	FR		Iowa, no gym
Uncommitted	Grace Kinsie	Grace	Kinsie	FR		
Uncommitted	Grayson Gall	Grayson	Gall	FR		Clemson, no gym
Uncommitted	Hadley Palmerton	Hadley	Palmerton	FR		Boise State, no gym
Uncommitted	Hannah Elliott	Hannah	Elliott	FR		
Uncommitted	Hannah Parker	Hannah	Parker	FR		FAU
Uncommitted	Hannah Wayman	Hannah	Wayman	FR		
Uncommitted	Hayley Lark	Hayley	Lark	FR		Elon
Uncommitted	Heidi Mueller	Heidi	Mueller	FR		2027
Uncommitted	Isabel Robbins	Isabel	Robbins	FR		
Uncommitted	Isabella Hubbell	Isabella	Hubbell	FR		ASU, no gym
Uncommitted	Isabelle Henson	Isabelle	Henson	FR		2027
Uncommitted	Isolde Barton	Isolde	Barton	FR		Dal
Uncommitted	Jada Roussin	Jada	Roussin	FR		
Uncommitted	Jenna Sonnhalter	Jenna	Sonnhalter	FR		Liberty
Uncommitted	Jersee Shortway	Jersee	Shortway	FR		Iowa, no gym
Uncommitted	Jocelyn Palmer	Jocelyn	Palmer	FR		NYU
Uncommitted	Jocelyne Gomez	Jocelyne	Gomez	FR		Arizona, no gym
Uncommitted	Julianna Cacavella	Julianna	Cacavella	FR		USC
Uncommitted	Kaela Yee	Kaela	Yee	FR		FIU
Uncommitted	Kaelan Brough	Kaelan	Brough	FR		
Uncommitted	Kaitlyn Garrett	Kaitlyn	Garrett	FR		
Uncommitted	Kaley McKeon	Kaley	McKeon	FR		
Uncommitted	Karina Granado	Karina	Granado	FR		
Uncommitted	Kate Edlin	Kate	Edlin	FR		2027
Uncommitted	Kate Gappmayer	Kate	Gappmayer	FR		
Uncommitted	Kate Lynch	Kate	Lynch	FR		Florida, no gym
Uncommitted	Katia Sinibaldi	Katia	Sinibaldi	FR		
Uncommitted	Katianna Pyne	Katianna	Pyne	FR		
Uncommitted	Kaydence Haver	Kaydence	Haver	FR		Hofstra
Uncommitted	Kayla Joe	Kayla	Joe	FR		Baylor
Uncommitted	Kayla O'Hara	Kayla	O'Hara	FR		UNH, no gym
Uncommitted	Kaylah Pearson	Kaylah	Pearson	FR		Tarleton track
Uncommitted	Kee Anne Cura	Kee Anne	Cura			
Uncommitted	Keira Gora	Keira	Gora	FR		Indiana cheer
Uncommitted	Kennady Chavarria	Kennady	Chavarria	FR		
Uncommitted	Khilee Morris-Krause	Khilee	Morris-Krause	FR		
Uncommitted	Kimiko Pausche	Kimiko	Pausche	FR		
Uncommitted	Kira Balazs	Kira	Balazs	FR		
Uncommitted	Kirtland Engh	Kirtland	Engh	FR		BYU, no gym
Uncommitted	Kyra Wyson	Kyra	Wyson	FR		
Uncommitted	Lana Pondart	Lana	Pondart	FR		
Uncommitted	Layla El-Subihy	Layla	El-Subihy	FR		NC State, no gym
Uncommitted	Safiya Morgan	Safiya	Morgan	FR		
Uncommitted	Leila Tensuan	Leila	Tensuan	FR		
Uncommitted	Leilana Salvini	Leilana	Salvini	FR		rutgers, non-gym
Uncommitted	Lexie Suastegui	Lexie	Suastegui	FR		
Uncommitted	Lillian Reinhart	Lillian	Reinhart	FR		
Uncommitted	Lily Guevara	Lily	Guevara	FR		
Uncommitted	Linnea Lagerbohm	Linnea	Lagerbohm	FR		
Uncommitted	Londyn Gahr	Londyn	Gahr	FR		
Uncommitted	Luciana Valdez Tirado	Luciana	Valdez Tirado	FR		
Uncommitted	Lunden Lowe	Lunden	Lowe	FR		MTSU
Uncommitted	Lyla Movahed	Lyla	Movahed	FR		2027
Uncommitted	Macy Pennington	Macy	Pennington	FR		OBU
Uncommitted	Maddie Gibbs	Maddie	Gibbs	FR		Indiana
Uncommitted	Madeleine Lépine	Madeleine	Lépine	FR		
Uncommitted	Maria Rowińska	Maria	Rowińska	FR		
Uncommitted	Mariah Anderson	Mariah	Anderson	FR		
Uncommitted	Mary Kate Raines	Mary Kate	Raines	FR		
Uncommitted	McKenzie Lall	McKenzie	Lall	FR		
Uncommitted	Megan Pawola	Megan	Pawola	FR		
Uncommitted	Megan Thel	Megan	Thel	FR		Retired
Uncommitted	Megan Wozniak	Megan	Wozniak	FR		
Uncommitted	Melia Goldsmith	Melia	Goldsmith	FR		
Uncommitted	Milana Sliusar	Milana	Sliusar	FR		
Uncommitted	Millie Dismond	Millie	Dismond	FR		
Uncommitted	Miya Kowta	Miya	Kowta	FR		Cal Poly
Uncommitted	Mkilah Jones	Mkilah	Jones	FR		
Uncommitted	Molly Vandelune	Molly	Vandelune	FR		
Uncommitted	Morgan Hellbusch	Morgan	Hellbusch	FR		Iowa, no gym
Uncommitted	Morgan Jewell	Morgan	Jewell	FR		
Uncommitted	Mya Brown	Mya	Brown	FR		
Uncommitted	Natalie Siegal	Natalie	Siegal	FR		
Uncommitted	Nia Dyer	Nia	Dyer	FR		
Uncommitted	Nikol Stoimenova	Nikol	Stoimenova	FR		
Uncommitted	Oli Davis	Oli	Davis	FR		LSU, no gym
Uncommitted	Olivia Wion	Olivia	Wion	FR		
Uncommitted	Paige Jarvis	Paige	Jarvis	FR		
Uncommitted	Payton Evans	Payton	Evans	FR		
Uncommitted	Payton Seal	Payton	Seal	FR		
Uncommitted	Peyton Lofton	Peyton	Lofton	FR		
Uncommitted	Pyper Fliehr	Pyper	Fliehr	FR		
Uncommitted	Quinn Clarkson	Quinn	Clarkson	FR		
Uncommitted	Rachel Dooley	Rachel	Dooley	FR		2027
Uncommitted	Reagan McGuire	Reagan	McGuire	FR		
Uncommitted	Rebecca Casula	Rebecca	Casula	FR		
Uncommitted	Riley O'Hara	Riley	O'Hara	FR		Mars Hill Acr
Uncommitted	Sarah Cameron	Sarah	Cameron	FR		
Uncommitted	Sarah Harper	Sarah	Harper	FR		
Uncommitted	Sarah Lam	Sarah	Lam	FR		
Uncommitted	Scarlett Arnaez	Scarlett	Arnaez	FR		UNC, no gym
Uncommitted	Sophia Tofinetti	Sophia	Tofinetti	FR		U of Toronto
Uncommitted	Sophie Hoang	Sophie	Hoang	FR		CU
Uncommitted	Sophie Williams	Sophie	Williams	FR		Iowa, no gym
Uncommitted	Sydney Lindenmeyer	Sydney	Lindenmeyer	FR		Ohio State, no gym
Uncommitted	Tabitha Kelly	Tabitha	Kelly	FR		USAFAP 2027
Uncommitted	Tatiana Tapia	Tatiana	Tapia	FR		
Uncommitted	Taylor Bennett	Taylor	Bennett	FR		
Uncommitted	Ruby Evans	Ruby	Evans	FR		
Uncommitted	Tayten Swain	Tayten	Swain	FR		Alabama, no gym
Uncommitted	Tegan Craggs	Tegan	Craggs	FR		
Uncommitted	Tiegan Trafford	Tiegan	Trafford	FR		
Uncommitted	Valentina Matica	Valentina	Matica	FR		
Uncommitted	Wesley Seagraves	Wesley	Seagraves	FR		UVA
Uncommitted	Zoë Lorz	Zoë	Lorz	FR		Queens
Uncommitted	Victoriane Charron	Victoriane	Charron	FR		
Uncommitted	Cloe Levesque	Cloe	Levesque			
Uncommitted	Daira Lamadrid	Daira	Lamadrid			
Uncommitted	Evandra Zlobec	Evandra	Zlobec			
Uncommitted	Janelle Nagle	Janelle	Nagle			Dal
Uncommitted	Jaylyn Nagle	Jaylyn	Nagle			
Uncommitted	Lana Herrera	Lana	Herrera			
Uncommitted	Lily Sihapanya	Lily	Sihapanya			
Uncommitted	Vega Chichón	Vega	Chichón			$roster$, E'\n')) line,
     lateral (select string_to_array(line, E'\t') as c) x;

select * from public.apply_roster_import(2027);

commit;
