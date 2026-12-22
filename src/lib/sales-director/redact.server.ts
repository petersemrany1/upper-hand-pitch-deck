// Positive vocabulary for sales dialogue. Keep order and punctuation, suppress
// out-of-vocabulary terms, known names and contact/payment spans before upload.
// Do not pass through arbitrary lowercase tokens from the transcriber.
const vocabulary = new Set(
  `
received arrive arrived seeing asked sending sent sure comfortable security coming click received screen booking put price point concerns difficult lot concerned entire old research around guess looking looked into currently realistic done got value circumstances changed prior affect impact affect look feel feel able recommendation rather coming having take think comfortable think worrying worried nervous prefer spend spending saving along haven't replied quote get talking enquire enquiry enquiries happening wanted respond say reacted see touch useful helpful reason history effect noticed recently particularly ask made caused recently reach bothered get made going bothering heard feeling bad reasons bothering attention thinking sort client initially find ideal problem only watched ago prompted triggered changed considering house hat pictures wedding noticed photographs difference wind partner discussion speaking advice consider give answered attend gone through straight away today unexpected expectations expensive can't thought thought budget limit discuss money ready booked clear work working question linking worked works wait information offer payment secure enough ask instead access aware like depends agreed terms comes value rushed time needs explain circumstances signed click online next follow except stuck difficult getting happen about call later lunch date works email send someone back week tomorrow call said price changing broke reason paid might afford rather information relevant account direct conversation funded matter proceed paying comfortable overseas comparing different before while focus every main run concern issue issues out outside sound sounds reason clinic unsure feels taking days researching versus access follow cancel understanding comfortable confidence question already feel work together callback able ready could won't mention appointment walk wait gone registered decide decision take get whatever use booked fair nothing dealing show decide available far hold special explain unsure option ready honestly honest bothered bothered much important government need concern numbers decision asking conversation able equally other city local realistically asked plan issue safe different flight stay reply asked actually through repeat free open wallet actually wife mum dad definitely delays soon find book over budget can't won't budget insurance need notice amount now down rather visit take high guy candidate know trying agreement viable fee amount call cannot way problem pay weekly open application happy looked limited resources going need unable best require owe staying expired trouble agreed ready spoken hoping expecting little least biggest phone receive allow paying driver driving parked travelling tomorrow following morning locked wanted thinking someone else answer reasons times offer closer come calendar fit clarify wishes quickly surgery stuff mate hey happy questions turned problem currently avoid wrong optional thinking reckon looks proceed replied busy anytime depends specific prefer comfortable open situation circumstances location
ato citizen australian citizenship open information applying rules details next step instalments repayment repayments pay off allows lets available taken out request willing interested comfortable called aloud sounded cool trust between per otherwise possibly easier rang requested later please anytime able costs could options refund returned returned returns arrive arrives check walk through goes dollars fee comes hold sec minute sent just coming closed prefer rather works if weekend weekend early give pick job paying show grafts transplanting decision choices convenient weekend over past weeks couple least sort health help aftercare together suitable find solution whereas since later hair daughter wedding soon looking into hairline concerns eventually response regarding came enquiring enquiry applying tell situation current right around morning shift due timeframe stage fact fact right months normal completely might pretty bought minimum usually after straight immediately compare comparison question picture taken yourself wear wearing started current afternoon cancel promise yesterday soon offer offering speak later refundable
a about above absolutely across actually add after again ago ahead all almost alone along already also although always am an and another answer any anybody anyone anything anywhere appointment appointments appreciate are aren't around as ask asked asking at away back bad be because been before being believe best better between big bit both but by call called calling calls came can can't cannot careful certainly change changed check clear close come comes coming completely concern concerns concerned confirm correct could couldn't couple course currently day days decide decided decision definitely depends did didn't different do does doesn't doing done don't down each early easy end enough even ever every everyone everything exactly example explain explained explaining expect expectations experience feel feeling feels felt few find fine first for form free from full give given glad go going good got great had half happy has hasn't have haven't having he he's hear heard hello help helps her here hey hi him his hold home hope how however i i'd i'll i'm i've if in information interested is isn't it it's its itself job just keep kind know knows last later let let's like little long look looked looking lot love make makes making many may maybe me mean means might mind more morning most much my myself need needed needs never next nice no nobody none normal normally now not nothing of off offer offered often oh ok okay on once only open or other our out over own part people perfect personally pick please point probably problem process put question questions quite rather really reason reasons remember right said same say saying says see send sent she she's should shouldn't since so some someone something sometimes soon sorry sort speak speaking start started still stop such sure take taken talk talking tell than thank thanks that that's the their them then there there's these they they'd they'll they're they've thing things think thinking this those though through time times to today together too try trying understand understood up us usually very want wanted was wasn't way we we'd we'll we're we've well were weren't what what's whatever when when's where where's which who who's why will with without won't work working would wouldn't yeah yes yet you you'd you'll you're you've your yourself
able afford affordable affordability against agree agreed allow allowed amount apply application approved approval ask available availability balance bank based book booked booking bookings budget bucks business busy buy callback cancel cancelled card cash charge charged cheap cheaper choice clinic clinics comfortable commitment compare comparing comparison confirm confirmation confused consider considering contact cost costs could cover credit date deposit details different discuss discussed discussing doctor done driving down due earlier either eligible eligibility employed employment ended expensive explain fees fee finance finances financial fit follow follow-up forward further funds funding go hold honest hour hours hundred ideal included income initial interest interested investment information job later leave left link location lunch matter meeting message minute minutes money month monthly months need option options organise outside overseas partner pay paying payment payments paid per phone plan plans possible price prices pricing procedure proceed provide qualify qualified range reach ready real receive received recommend refund refunded refundable release remaining research reschedule return ring safe savings schedule scheduled second secure see send service set show sign signed situation slot sms someone sort specialist spend spent split spouse super superannuation support text thinking thousand till tomorrow total treatment try unable understand upfront value visit wait weekly week weeks weekend weekdays wife husband family available afternoon evening tonight monday tuesday wednesday thursday friday saturday sunday o'clock am pm notice travel distance away appointment paperwork arrive arrival attend attendance see free hold
hair transplant group loss transplanting thinning thin front back sides crown receding receded hairline line areas area donor photos photo picture pictures hat hats confidence confident notice noticed started years year pretty happy unhappy look looks feel natural results goal grow grown growth surgery recovery problem procedure concerned bothered bothering long noticed face mirror wind swimming appearance expectations interested research treatment consultation consultations consult consults online local aftercare journey outcome explain education options researching advice information advice come impact wanted pain reason difference experience affect affecting day situation happened happening example explain imagine change reason
yeah yep nah um uh sure absolutely alright right cool mate lovely awesome beautiful easy amazing fantastic nice obviously basically actually probably entirely simply potentially generally definitely whenever whole while already totally pretty fair makes sense quickly couple bit even probably usually mainly honestly definitely exactly alright reckon guess hard difficult wait waiting chat chat after access open happy discuss suggest permission after months sorry unfortunately option possibility ask prefer rather bring turn out end ends show happy take come tomorrow let wait unable enough able interested practical workable expensive beyond budget manage can cannot able afford still regardless other either neither both options too high too much declines declined approved rejected likely possible allowed approval refused unable qualify doesn't didn't interested forgotten offer tried already flat can't do just ask explain why got more available truly worth expected explain fixed breakdown also even temporary gap concern hold dates appointment working bring want during mind all fit discuss consults paid wasn't matter worry worried far expensive cheap change now wearing cover embarrassed personal reason confidence want thanks appreciate goodbye bye soon speak next speak later looked understand help tell understand going today bit agree available weekday afternoon
`
    .toLowerCase()
    .split(/\s+/),
);
const confidential =
  /\b(?:card (?:details|number|expiry)|credit card|debit card|cvv|cvc|expiry|security (?:code|number)|back of (?:the|your) card|account (?:number|name)|bsb|address|e-?mail|postcode|date of birth|birthday|phone number|mobile number|street|road|avenue|license|licence|medication|diagnosed|prescription|passport|password|passwords)\b/i;
const numberWords =
  /^(?:oh|zero|one|two|three|four|five|six|seven|eight|nine|ten|double|triple|hundred|thousand|million)$/i;
export function redact(raw: string, names: string[]) {
  const excluded = new Set(
    names
      .join(" ")
      .toLowerCase()
      .match(/[a-z']+/g) ?? [],
  );
  const lines = raw
    .normalize("NFKC")
    .replace(/[’‘]/g, "'")
    .replace(
      /\b(?:at|around|from|until)\s+(?:[0-9]{1,2}(?::[0-9]{2})?\s*(?:am|pm)?|(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s*(?:am|pm|o'clock))\b/gi,
      " [time] ",
    )
    .replace(/\b(?:https?:\/\/|www\.)\S+|\S+@\S+/gi, " [private] ")
    .replace(/\[[\d.]+[–-][\d.]+\]\s*Speaker [\w-]+:/gi, " ")
    .split(/(?<=[.!?])\s+|\n+/);
  let privateNext = false;
  const safe = lines
    .map((line) => {
      const secret = confidential.test(line);
      const skip = privateNext || secret;
      privateNext = secret;
      if (skip) return "[private].";
      return line
        .replace(
          /\b(?:my name is|this is|speaking (?:to|with)|your name is|dr\.?|doctor|mr\.?|mrs\.?)\s+[a-z'-]+/gi,
          "[private]",
        )
        .replace(/[^\s,.?!]+/g, (w) => {
          const word = w.toLowerCase();
          if (word === "[time]") return word;
          return !excluded.has(word) &&
            !numberWords.test(word) &&
            vocabulary.has(word)
            ? w
            : "[private]";
        });
    })
    .join(" ");
  return safe
    .replace(/\[private\](?:[\s,]*\[private\])+/g, "[private]")
    .replace(/\s+/g, " ")
    .trim();
}
