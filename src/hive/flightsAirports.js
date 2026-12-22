/*
 * Airports for Flight Watch: IATA code, city, latitude, longitude, country code.
 * About 165 major airports, coordinates from public airport data. Read by the watch form (airportSuggest)
 * and the map. An airport not in this list still works for fares; it just isn't drawn.
 */
export const AIRPORTS = [
  ['DFW', 'Dallas Fort Worth', 32.90, -97.04, 'US'], ['DAL', 'Dallas Love Field', 32.85, -96.85, 'US'], ['IAH', 'Houston Bush', 29.99, -95.34, 'US'],
  ['HOU', 'Houston Hobby', 29.65, -95.28, 'US'], ['AUS', 'Austin', 30.19, -97.67, 'US'], ['SAT', 'San Antonio', 29.53, -98.47, 'US'],
  ['OKC', 'Oklahoma City', 35.39, -97.60, 'US'], ['MSY', 'New Orleans', 29.99, -90.26, 'US'], ['MEM', 'Memphis', 35.04, -89.98, 'US'],
  ['BNA', 'Nashville', 36.12, -86.68, 'US'], ['STL', 'St. Louis', 38.75, -90.37, 'US'], ['MCI', 'Kansas City', 39.30, -94.71, 'US'],
  ['MSP', 'Minneapolis', 44.88, -93.22, 'US'], ['ORD', 'Chicago O’Hare', 41.98, -87.90, 'US'], ['MDW', 'Chicago Midway', 41.79, -87.75, 'US'],
  ['DTW', 'Detroit', 42.21, -83.35, 'US'], ['CLE', 'Cleveland', 41.41, -81.85, 'US'], ['CVG', 'Cincinnati', 39.05, -84.67, 'US'],
  ['IND', 'Indianapolis', 39.72, -86.29, 'US'], ['ATL', 'Atlanta', 33.64, -84.43, 'US'], ['CLT', 'Charlotte', 35.21, -80.94, 'US'],
  ['RDU', 'Raleigh Durham', 35.88, -78.79, 'US'], ['JAX', 'Jacksonville', 30.49, -81.69, 'US'], ['MCO', 'Orlando', 28.43, -81.31, 'US'],
  ['TPA', 'Tampa', 27.98, -82.53, 'US'], ['FLL', 'Fort Lauderdale', 26.07, -80.15, 'US'], ['MIA', 'Miami', 25.80, -80.29, 'US'],
  ['BWI', 'Baltimore', 39.18, -76.67, 'US'], ['DCA', 'Washington National', 38.85, -77.04, 'US'], ['IAD', 'Washington Dulles', 38.95, -77.46, 'US'],
  ['PHL', 'Philadelphia', 39.87, -75.24, 'US'], ['EWR', 'Newark', 40.69, -74.17, 'US'], ['JFK', 'New York JFK', 40.64, -73.78, 'US'],
  ['BOS', 'Boston', 42.37, -71.01, 'US'], ['DEN', 'Denver', 39.86, -104.67, 'US'], ['ABQ', 'Albuquerque', 35.04, -106.61, 'US'],
  ['ELP', 'El Paso', 31.81, -106.40, 'US'], ['PHX', 'Phoenix', 33.43, -112.01, 'US'], ['LAS', 'Las Vegas', 36.08, -115.15, 'US'],
  ['SLC', 'Salt Lake City', 40.79, -111.98, 'US'], ['BOI', 'Boise', 43.56, -116.22, 'US'], ['RNO', 'Reno', 39.50, -119.77, 'US'],
  ['PDX', 'Portland', 45.59, -122.60, 'US'], ['SEA', 'Seattle', 47.45, -122.31, 'US'], ['SFO', 'San Francisco', 37.62, -122.38, 'US'],
  ['SJC', 'San Jose', 37.36, -121.93, 'US'], ['SMF', 'Sacramento', 38.70, -121.59, 'US'], ['LAX', 'Los Angeles', 33.94, -118.41, 'US'],
  ['SAN', 'San Diego', 32.73, -117.19, 'US'], ['HNL', 'Honolulu', 21.32, -157.92, 'US'], ['ANC', 'Anchorage', 61.17, -149.99, 'US'],
  ['SJU', 'San Juan', 18.44, -66.00, 'PR'],
  /* Canada and Mexico, Central and South America, Caribbean */
  ['YYZ', 'Toronto Pearson', 43.68, -79.63, 'CA'], ['YVR', 'Vancouver', 49.19, -123.18, 'CA'], ['YUL', 'Montreal', 45.47, -73.74, 'CA'],
  ['YYC', 'Calgary', 51.13, -114.01, 'CA'], ['YEG', 'Edmonton', 53.31, -113.58, 'CA'], ['YOW', 'Ottawa', 45.32, -75.67, 'CA'],
  ['MEX', 'Mexico City', 19.44, -99.07, 'MX'], ['CUN', 'Cancun', 21.04, -86.88, 'MX'], ['GDL', 'Guadalajara', 20.52, -103.31, 'MX'],
  ['GUA', 'Guatemala City', 14.58, -90.53, 'GT'], ['SAL', 'San Salvador', 13.44, -89.06, 'SV'], ['MGA', 'Managua', 12.14, -86.17, 'NI'],
  ['SJO', 'San José, Costa Rica', 9.99, -84.21, 'CR'], ['PTY', 'Panama City', 9.07, -79.38, 'PA'], ['HAV', 'Havana', 22.99, -82.41, 'CU'],
  ['NAS', 'Nassau', 25.04, -77.47, 'BS'], ['BOG', 'Bogotá', 4.70, -74.15, 'CO'], ['UIO', 'Quito', -0.13, -78.36, 'EC'],
  ['LIM', 'Lima', -12.02, -77.11, 'PE'], ['SCL', 'Santiago', -33.39, -70.79, 'CL'], ['LPB', 'La Paz', -16.51, -68.19, 'BO'],
  ['GRU', 'São Paulo Guarulhos', -23.43, -46.47, 'BR'], ['GIG', 'Rio de Janeiro Galeão', -22.81, -43.25, 'BR'], ['EZE', 'Buenos Aires Ezeiza', -34.82, -58.54, 'AR'],
  ['MVD', 'Montevideo', -34.84, -56.03, 'UY'], ['ASU', 'Asunción', -25.24, -57.52, 'PY'],
  /* Europe */
  ['LHR', 'London Heathrow', 51.47, -0.46, 'GB'], ['LGW', 'London Gatwick', 51.15, -0.19, 'GB'], ['MAN', 'Manchester', 53.35, -2.27, 'GB'],
  ['EDI', 'Edinburgh', 55.95, -3.37, 'GB'], ['DUB', 'Dublin', 53.42, -6.27, 'IE'], ['CDG', 'Paris Charles de Gaulle', 49.01, 2.55, 'FR'],
  ['ORY', 'Paris Orly', 48.72, 2.38, 'FR'], ['NCE', 'Nice', 43.66, 7.22, 'FR'], ['AMS', 'Amsterdam Schiphol', 52.31, 4.76, 'NL'],
  ['FRA', 'Frankfurt', 50.03, 8.57, 'DE'], ['MUC', 'Munich', 48.35, 11.79, 'DE'], ['BER', 'Berlin Brandenburg', 52.36, 13.50, 'DE'],
  ['DUS', 'Düsseldorf', 51.29, 6.77, 'DE'], ['HAM', 'Hamburg', 53.63, 9.99, 'DE'], ['ZRH', 'Zürich', 47.46, 8.55, 'CH'],
  ['GVA', 'Geneva', 46.24, 6.11, 'CH'], ['VIE', 'Vienna', 48.11, 16.57, 'AT'], ['BRU', 'Brussels', 50.90, 4.48, 'BE'],
  ['LUX', 'Luxembourg', 49.63, 6.21, 'LU'], ['CPH', 'Copenhagen', 55.62, 12.66, 'DK'], ['ARN', 'Stockholm Arlanda', 59.65, 17.92, 'SE'],
  ['OSL', 'Oslo', 60.19, 11.10, 'NO'], ['HEL', 'Helsinki', 60.32, 24.96, 'FI'], ['KEF', 'Reykjavík Keflavík', 63.99, -22.61, 'IS'],
  ['MAD', 'Madrid', 40.47, -3.57, 'ES'], ['BCN', 'Barcelona', 41.30, 2.08, 'ES'], ['PMI', 'Palma de Mallorca', 39.55, 2.74, 'ES'],
  ['TFS', 'Tenerife South', 28.04, -16.57, 'ES'], ['LPA', 'Gran Canaria', 27.93, -15.39, 'ES'], ['LIS', 'Lisbon', 38.77, -9.13, 'PT'],
  ['OPO', 'Porto', 41.24, -8.68, 'PT'], ['FCO', 'Rome Fiumicino', 41.80, 12.25, 'IT'], ['MXP', 'Milan Malpensa', 45.63, 8.72, 'IT'],
  ['VCE', 'Venice', 45.51, 12.35, 'IT'], ['NAP', 'Naples', 40.88, 14.29, 'IT'], ['ATH', 'Athens', 37.94, 23.94, 'GR'],
  ['IST', 'Istanbul', 41.26, 28.74, 'TR'], ['PRG', 'Prague', 50.10, 14.26, 'CZ'], ['WAW', 'Warsaw', 52.17, 20.97, 'PL'],
  ['KRK', 'Kraków', 50.08, 19.78, 'PL'], ['BUD', 'Budapest', 47.44, 19.26, 'HU'], ['SVO', 'Moscow Sheremetyevo', 55.97, 37.41, 'RU'],
  /* Middle East and Africa */
  ['DXB', 'Dubai', 25.25, 55.36, 'AE'], ['AUH', 'Abu Dhabi', 24.43, 54.65, 'AE'], ['DOH', 'Doha', 25.27, 51.61, 'QA'],
  ['BAH', 'Bahrain', 26.27, 50.63, 'BH'], ['RUH', 'Riyadh', 24.96, 46.70, 'SA'], ['JED', 'Jeddah', 21.68, 39.16, 'SA'],
  ['MCT', 'Muscat', 23.59, 58.28, 'OM'], ['TLV', 'Tel Aviv Ben Gurion', 32.01, 34.89, 'IL'], ['CAI', 'Cairo', 30.12, 31.41, 'EG'],
  ['CMN', 'Casablanca', 33.37, -7.59, 'MA'], ['ALG', 'Algiers', 36.69, 3.22, 'DZ'], ['TUN', 'Tunis', 36.85, 10.23, 'TN'],
  ['JNB', 'Johannesburg', -26.13, 28.24, 'ZA'], ['CPT', 'Cape Town', -33.97, 18.60, 'ZA'], ['NBO', 'Nairobi', -1.32, 36.93, 'KE'],
  ['ADD', 'Addis Ababa', 8.98, 38.80, 'ET'], ['EBB', 'Entebbe', 0.04, 32.44, 'UG'], ['KGL', 'Kigali', -1.97, 30.14, 'RW'],
  ['LOS', 'Lagos', 6.58, 3.32, 'NG'], ['ACC', 'Accra', 5.61, -0.17, 'GH'], ['MPM', 'Maputo', -25.92, 32.57, 'MZ'],
  ['MRU', 'Mauritius', -20.43, 57.68, 'MU'], ['SEZ', 'Seychelles', -4.67, 55.52, 'SC'],
  /* South and Southeast Asia */
  ['DEL', 'Delhi', 28.56, 77.10, 'IN'], ['BOM', 'Mumbai', 19.09, 72.87, 'IN'], ['BLR', 'Bengaluru', 12.95, 77.67, 'IN'],
  ['DAC', 'Dhaka', 23.84, 90.40, 'BD'], ['KTM', 'Kathmandu', 27.70, 85.36, 'NP'], ['CMB', 'Colombo', 7.18, 79.88, 'LK'],
  ['BKK', 'Bangkok Suvarnabhumi', 13.69, 100.75, 'TH'], ['SIN', 'Singapore Changi', 1.36, 103.99, 'SG'], ['KUL', 'Kuala Lumpur', 2.75, 101.71, 'MY'],
  ['CGK', 'Jakarta', -6.13, 106.66, 'ID'], ['DPS', 'Bali Denpasar', -8.75, 115.17, 'ID'], ['MNL', 'Manila', 14.51, 121.02, 'PH'],
  ['HAN', 'Hanoi', 21.22, 105.81, 'VN'], ['SGN', 'Ho Chi Minh City', 10.82, 106.65, 'VN'],
  /* East Asia */
  ['HKG', 'Hong Kong', 22.31, 113.91, 'HK'], ['PEK', 'Beijing Capital', 40.08, 116.58, 'CN'], ['PVG', 'Shanghai Pudong', 31.14, 121.81, 'CN'],
  ['CAN', 'Guangzhou', 23.39, 113.30, 'CN'], ['CTU', 'Chengdu', 30.58, 103.95, 'CN'], ['TPE', 'Taipei Taoyuan', 25.08, 121.23, 'TW'],
  ['ICN', 'Seoul Incheon', 37.46, 126.44, 'KR'], ['NRT', 'Tokyo Narita', 35.76, 140.39, 'JP'], ['HND', 'Tokyo Haneda', 35.55, 139.78, 'JP'],
  ['KIX', 'Osaka Kansai', 34.43, 135.24, 'JP'], ['FUK', 'Fukuoka', 33.59, 130.45, 'JP'],
  /* Oceania */
  ['SYD', 'Sydney', -33.95, 151.18, 'AU'], ['MEL', 'Melbourne', -37.67, 144.84, 'AU'], ['BNE', 'Brisbane', -27.38, 153.12, 'AU'],
  ['PER', 'Perth', -31.94, 115.97, 'AU'], ['AKL', 'Auckland', -37.01, 174.79, 'NZ'], ['NAN', 'Nadi, Fiji', -17.76, 177.44, 'FJ'],
];

const norm = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const BY_CODE = new Map(AIRPORTS.map(([code, city, lat, lon, cc]) => [code, { code, city, lat, lon, cc }]));

/** The directory entry for a code, or null. */
export const airportFor = (code) => BY_CODE.get(String(code || '').toUpperCase()) || null;

/**
 * Matches for what someone has typed so far: a code prefix ranks first, then
 * a city word. "da" gives DAL and DFW; "lond" gives LHR and LGW. Accents don't matter.
 */
export function airportSuggest(query, limit = 6) {
  const q = norm(String(query || '').trim());
  if (!q) return [];
  const hits = [];
  for (const a of BY_CODE.values()) {
    const code = a.code.toLowerCase();
    const city = norm(a.city);
    if (code.startsWith(q)) hits.push([0, a]);
    else if (city.startsWith(q)) hits.push([1, a]);
    else if (city.split(/[\s’'-]+/).some((w) => w.startsWith(q))) hits.push([2, a]);
  }
  return hits.sort((x, y) => x[0] - y[0] || x[1].code.localeCompare(y[1].code)).slice(0, limit).map(([, a]) => a);
}
