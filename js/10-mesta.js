/* 10-mesta.js — cities, coordinates and the kilometre calculation
   Part of the Service dog application. All files in the js/ folder
   share one global scope and are loaded in the order given by the number in their name. */

/* ---- cities: name, latitude, longitude, region C=Bohemia M=Moravia/Silesia ---- */
const MESTA = [
["Praha",50.075,14.437,"C"],["Kladno",50.147,14.103,"C"],["Beroun",49.964,14.072,"C"],
["Příbram",49.689,14.010,"C"],["Benešov",49.783,14.687,"C"],["Kolín",50.028,15.200,"C"],
["Kutná Hora",49.948,15.268,"C"],["Nymburk",50.186,15.041,"C"],["Mladá Boleslav",50.412,14.903,"C"],
["Mělník",50.350,14.474,"C"],["Kralupy nad Vltavou",50.241,14.312,"C"],["Rakovník",50.104,13.732,"C"],
["Slaný",50.230,14.086,"C"],["Brandýs nad Labem",50.185,14.662,"C"],["Říčany",49.992,14.653,"C"],
["Poděbrady",50.142,15.119,"C"],["Čáslav",49.911,15.390,"C"],["Hořovice",49.836,13.902,"C"],
["Sedlčany",49.660,14.427,"C"],["Vlašim",49.706,14.900,"C"],
["Plzeň",49.747,13.377,"C"],["Rokycany",49.742,13.594,"C"],["Klatovy",49.395,13.295,"C"],
["Domažlice",49.440,12.929,"C"],["Tachov",49.795,12.633,"C"],["Sušice",49.231,13.522,"C"],
["Písek",49.309,14.147,"C"],["Strakonice",49.261,13.902,"C"],["Tábor",49.414,14.657,"C"],
["České Budějovice",48.974,14.474,"C"],["Český Krumlov",48.811,14.315,"C"],["Jindřichův Hradec",49.144,15.003,"C"],
["Prachatice",49.013,13.997,"C"],["Třeboň",48.999,14.770,"C"],["Dačice",49.081,15.435,"C"],
["Karlovy Vary",50.232,12.871,"C"],["Cheb",50.079,12.373,"C"],["Sokolov",50.181,12.640,"C"],
["Mariánské Lázně",49.964,12.701,"C"],["Ostrov",50.306,12.940,"C"],
["Chomutov",50.460,13.418,"C"],["Most",50.503,13.636,"C"],["Teplice",50.640,13.825,"C"],
["Ústí nad Labem",50.661,14.032,"C"],["Děčín",50.774,14.194,"C"],["Litoměřice",50.534,14.132,"C"],
["Louny",50.354,13.797,"C"],["Žatec",50.327,13.545,"C"],["Litvínov",50.601,13.610,"C"],
["Bílina",50.548,13.777,"C"],["Roudnice nad Labem",50.425,14.259,"C"],["Rumburk",50.951,14.557,"C"],
["Varnsdorf",50.911,14.618,"C"],
["Liberec",50.767,15.056,"C"],["Jablonec nad Nisou",50.724,15.171,"C"],["Česká Lípa",50.686,14.537,"C"],
["Turnov",50.587,15.157,"C"],["Semily",50.603,15.331,"C"],["Nový Bor",50.757,14.554,"C"],
["Jilemnice",50.610,15.505,"C"],
["Hradec Králové",50.209,15.832,"C"],["Pardubice",50.038,15.779,"C"],["Náchod",50.416,16.164,"C"],
["Jičín",50.436,15.351,"C"],["Trutnov",50.561,15.912,"C"],["Dvůr Králové nad Labem",50.432,15.814,"C"],
["Rychnov nad Kněžnou",50.163,16.276,"C"],["Vrchlabí",50.628,15.610,"C"],["Chrudim",49.951,15.795,"C"],
["Svitavy",49.755,16.469,"C"],["Ústí nad Orlicí",49.974,16.394,"C"],["Česká Třebová",49.904,16.446,"C"],
["Litomyšl",49.872,16.311,"C"],["Vysoké Mýto",49.953,16.161,"C"],
["Havlíčkův Brod",49.608,15.581,"C"],["Chotěboř",49.721,15.671,"C"],["Pelhřimov",49.431,15.223,"C"],
["Humpolec",49.542,15.359,"C"],
["Jihlava",49.396,15.591,"M"],["Třebíč",49.215,15.882,"M"],["Žďár nad Sázavou",49.563,15.939,"M"],
["Velké Meziříčí",49.355,16.012,"M"],["Nové Město na Moravě",49.561,16.074,"M"],["Telč",49.184,15.453,"M"],
["Moravské Budějovice",49.052,15.808,"M"],["Bystřice nad Pernštejnem",49.523,16.263,"M"],
["Brno",49.195,16.608,"M"],["Ivanovice na Hané",49.307,17.093,"M"],["Vyškov",49.277,16.999,"M"],
["Blansko",49.363,16.644,"M"],["Boskovice",49.488,16.660,"M"],["Břeclav",48.759,16.882,"M"],
["Hodonín",48.849,17.132,"M"],["Kyjov",49.010,17.124,"M"],["Znojmo",48.856,16.049,"M"],
["Mikulov",48.806,16.638,"M"],["Slavkov u Brna",49.153,16.876,"M"],["Bučovice",49.148,17.000,"M"],
["Tišnov",49.349,16.425,"M"],["Kuřim",49.298,16.531,"M"],["Ivančice",49.101,16.377,"M"],
["Moravský Krumlov",49.049,16.310,"M"],["Hustopeče",48.941,16.737,"M"],["Veselí nad Moravou",48.954,17.379,"M"],
["Olomouc",49.594,17.251,"M"],["Prostějov",49.472,17.112,"M"],["Přerov",49.455,17.451,"M"],
["Šumperk",49.965,16.971,"M"],["Jeseník",50.229,17.204,"M"],["Zábřeh",49.882,16.872,"M"],
["Mohelnice",49.777,16.918,"M"],["Hranice",49.548,17.735,"M"],["Lipník nad Bečvou",49.527,17.586,"M"],
["Litovel",49.701,17.076,"M"],["Uničov",49.771,17.122,"M"],["Šternberk",49.735,17.297,"M"],
["Zlín",49.226,17.667,"M"],["Kroměříž",49.298,17.393,"M"],["Uherské Hradiště",49.070,17.459,"M"],
["Uherský Brod",49.025,17.647,"M"],["Vsetín",49.339,17.996,"M"],["Valašské Meziříčí",49.472,17.971,"M"],
["Otrokovice",49.209,17.531,"M"],["Holešov",49.333,17.577,"M"],["Rožnov pod Radhoštěm",49.459,18.144,"M"],
["Luhačovice",49.100,17.756,"M"],["Bystřice pod Hostýnem",49.400,17.673,"M"],["Napajedla",49.172,17.511,"M"],
["Ostrava",49.820,18.262,"M"],["Opava",49.938,17.902,"M"],["Havířov",49.780,18.436,"M"],
["Karviná",49.854,18.542,"M"],["Frýdek-Místek",49.683,18.350,"M"],["Třinec",49.677,18.671,"M"],
["Nový Jičín",49.594,18.010,"M"],["Kopřivnice",49.599,18.145,"M"],["Krnov",50.089,17.704,"M"],
["Bruntál",49.988,17.465,"M"],["Bohumín",49.903,18.359,"M"],["Orlová",49.865,18.430,"M"],
["Český Těšín",49.746,18.626,"M"],["Studénka",49.719,18.077,"M"]
].map(function(m){return {nazev:m[0],lat:m[1],lon:m[2],oblast:m[3]};});

const VYJEZD = {
  PRAHA: {nazev:'Praha', lat:50.075, lon:14.437}
};

/* --- cities missing from the basic list --- */
const EXTRA_MESTA = [
["Stod",49.639,13.166,"C"],["Frýdlant",50.921,15.081,"C"],["Nové Město nad Metují",50.345,16.152,"C"],
["Broumov",50.585,16.332,"C"],["Moravská Třebová",49.757,16.664,"M"],["Letovice",49.549,16.574,"M"],
["Vítkov",49.775,17.751,"M"],["Neratovice",50.259,14.517,"C"],["Horažďovice",49.320,13.702,"C"],
["Kadaň",50.381,13.272,"C"],["Nové Město na Moravě",49.561,16.074,"M"],["Šternberk",49.735,17.297,"M"],
["Vizovice",49.223,17.855,"M"],["Karviná",49.854,18.542,"M"],["Milevsko",49.452,14.360,"C"],
["Nové Strašecí",50.150,13.898,"C"],["Hustopeče",48.941,16.737,"M"],["Podbořany",50.228,13.415,"C"],
["Vrchlabí",50.628,15.610,"C"],["Bílovec",49.757,18.017,"M"],["Odry",49.662,17.831,"M"],
["Krnov",50.089,17.704,"M"],["Vítkovice",49.808,18.267,"M"],["Duchcov",50.601,13.746,"C"],
["Ledeč nad Sázavou",49.694,15.279,"C"],["Kaplice",48.739,14.494,"C"],["Nepomuk",49.486,13.579,"C"]
];
/* ---- kilometre calculation ---- */
function najdiMesto(txt){
  const q=bez(txt); if(!q) return null;
  const m=MESTA.find(function(m){return bez(m.nazev)===q;})
      || MESTA.find(function(m){return bez(m.nazev).indexOf(q)===0;})
      || MESTA.find(function(m){return bez(m.nazev).indexOf(q)>-1;}) || null;
  if(m) return m;
  /* “Třinec-Podlesí” or “Ostrava-Poruba” — the part after the hyphen is a district, the city is before it */
  const pred=q.split(/[-–]/)[0].trim();
  return (pred && pred!==q) ? najdiMesto(pred) : null;
}
function vzdusne(a,b){
  const R=6371, rad=Math.PI/180;
  const dLat=(b.lat-a.lat)*rad, dLon=(b.lon-a.lon)*rad;
  const x=Math.sin(dLat/2)**2+Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin(dLon/2)**2;
  return 2*R*Math.asin(Math.sqrt(x));
}
/* Kilometres for an order are calculated by kmProObjednavku above — it also knows the manually
   saved distances of providers, so only that one is used. */


/* --- data preparation at start --- */
function pripravRozsireni(){
  EXTRA_MESTA.forEach(function(m){
    if(!MESTA.some(function(x){return bez(x.nazev)===bez(m[0]);}))
      MESTA.push({nazev:m[0],lat:m[1],lon:m[2],oblast:m[3]});
  });
  if(!Array.isArray(S.poskytovatele)) S.poskytovatele=[];
  if(!S.poskytovatele.length && !jenCteni()) nactiVychoziPoskytovatele(false);   // the viewer does not invent the default list
  doplnKmVsem(false);
}
function kmZ(start,mesto){
  const c=najdiMesto(mesto);
  if(!c) return null;
  return {km:Math.round(vzdusne(start,c)*(S.nastaveni.koeficient||1.25)),oblast:c.oblast,mesto:c.nazev};
}
function doplnKm(p){
  if(p.rucne) return p;
  const a=kmZ(VYJEZD.PRAHA,p.mesto);
  if(a){p.kmPraha=a.km;p.oblast=a.oblast;}
  return p;
}
function doplnKmVsem(vzdyZnovu){
  S.poskytovatele.forEach(function(p){
    if(vzdyZnovu) p.rucne=false;
    if(!p.oblast || vzdyZnovu) doplnKm(p);
    if(!p.oblast){const c=najdiMesto(p.mesto); if(c) p.oblast=c.oblast;}
  });
}
function najdiPoskytovatele(nazev){
  const q=bez(nazev); if(!q) return null;
  /* A half-typed empty row from the Providers tab and very short names are
     not counted — an empty name is contained in every text, so it used to
     “match” every order (4.5). */
  const s=S.poskytovatele.filter(function(p){ return !p._novy && bez(p.nazev).length>=3; });
  return s.find(function(p){return bez(p.nazev)===q;})
      || s.find(function(p){return bez(p.nazev).indexOf(q)>-1 && q.length>4;})
      || s.find(function(p){return bez(p.nazev).length>4 && q.indexOf(bez(p.nazev))>-1;}) || null;
}
/* km for a given order — the departure is always from Prague */
function kmProObjednavku(dodavatel,nazev,mesto,poskytovatelId){
  /* since 4.0: if the order is linked to the registry, the provider is taken by id */
  const p=(poskytovatelId && S.poskytovatele.find(function(x){return x.id===poskytovatelId;})) || najdiPoskytovatele(nazev);
  /* Saved km of the provider — only when really filled in, otherwise calculated from the city. */
  const j=p ? Number(p.kmPraha) : 0;
  if(j>0) return {vyjezdZ:VYJEZD.PRAHA.nazev,jednosmer:j,celkem:j*2,cil:p.mesto};
  const v=kmZ(VYJEZD.PRAHA,mesto||(p&&p.mesto));
  if(!v) return null;
  return {vyjezdZ:VYJEZD.PRAHA.nazev,jednosmer:v.km,celkem:v.km*2,cil:v.mesto};
}
