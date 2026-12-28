// Working out a student's sex from their given names, so it doesn't have to be typed for
// everyone. Names are written surname first ("Pacific Pleasance"), so the given names are
// every word after the first. Names used for both boys and girls (Victory, Favour, Blessed,
// Temitope…) are left for the teacher to set with one tap.

const MALE = `samuel michael maleek malik daniel joel joshua david emmanuel umar usman enoch mustaqeem
richard sultan dhikrullahi fuad fuhad john james peter paul joseph stephen matthew mark luke andrew
philip timothy isaac abraham jacob moses aaron elijah solomon gideon caleb benjamin nathaniel
nathan elisha jeremiah ezekiel daniel samson simon thomas victor vincent henry george charles
william edward francis anthony kenneth kingsley collins frank felix godwin godspower emeka
chukwuemeka obinna ifeanyi chidi chidiebere ikenna nnamdi chinonso chukwudi chibuike tochukwu
kayode babatunde tunde adewale olumide kunle segun femi bayo gbenga damilare oluwadamilare
sodiq kabir abdulkabir abdul abdullahi abdulrahman abdulrasaq ibrahim musa ahmed hammed muhammed
mohammed muhammad mustapha lateef rasheed toheeb habeeb azeez waheed ridwan faruq farouk akorede
korede okikiola okiki adebayo adeyemi oluwaseyi seyi wale dayo tosin`
  .split(/\s+/)
  .filter(Boolean);

const FEMALE = `pleasance basirat victoria jochebed chimamanda precious rosemary faridat farida sofiyat
sofiat sophia mary mistura misturah emmanuella faith radiance ifeoluwa tohirat tohira elizabeth
grace mercy esther ruth deborah rebecca sarah blessing joy peace patience comfort hannah abigail
miriam rachel janet jennifer christiana christianah funmilayo funmi bisola bukola yetunde folake
kemi aisha aishat fatima fatimah zainab hafsat rukayat khadijat halimat semilore chiamaka ngozi
adaeze amaka chioma nneka ifeoma oluchi ebere juliet judith josephine lydia martha naomi priscilla
susan helen florence gloria stella vivian evelyn anita angela agnes beatrice cynthia doris
esther eunice joyce lilian linda margaret monica patricia rita rose roseline sandra veronica
precious praise princess queen favourite tolulope? oluwatoyin toyin titilayo titi`
  .split(/\s+/)
  .map((n) => n.replace(/\?$/, ""))
  .filter(Boolean);

const male = new Set(MALE);
const female = new Set(FEMALE);

// "Male", "Female", or "" when the given names don't say.
export function guessSex(name) {
  const words = String(name ?? "")
    .toLowerCase()
    .replace(/[^a-z\s'-]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  const given = words.length > 1 ? words.slice(1) : words;
  let m = 0;
  let f = 0;
  for (const w of given) {
    if (male.has(w)) m++;
    if (female.has(w)) f++;
  }
  if (m && !f) return "Male";
  if (f && !m) return "Female";
  return "";
}
