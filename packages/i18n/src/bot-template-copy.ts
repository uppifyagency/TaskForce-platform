import { i18n as defaultI18n } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import type { BotTemplate } from "@rakazo/contracts";

type BotTemplateCopy = Pick<BotTemplate, "name" | "summary" | "sample">;

/**
 * Each template's name, summary and sample in the app's language. The English here must match
 * `BOT_TEMPLATES` (a test checks); a template without copy here shows the server's English.
 */
export function botTemplateCopy(template: BotTemplate, i18n = defaultI18n): BotTemplateCopy {
  switch (template.id) {
    case "morning-briefing":
      return {
        name: i18n._(msg`Morning briefing`),
        summary: i18n._(msg`Your day at a glance, every weekday morning`),
        sample: i18n._(msg`**Thursday**

**Calendar**
- 10:00 Design review, moved to 11:30
- 14:00 Call with Dana

**Needs you**
- Alex asked for the Q4 numbers by noon
- A contract is waiting for your signature

**Worth knowing**
- Light rain after 4pm
- Two stories on the topics you follow`),
      };
    case "inbox-triage":
      return {
        name: i18n._(msg`Inbox triage`),
        summary: i18n._(msg`Sorts new email and drafts the replies`),
        sample: i18n._(msg`**12 new since 8:00**

**Reply needed**
1. Priya wants to move Friday's review. Draft: "Friday works if we start at 2."
2. Your card expires on the 30th. Draft ready.
3. Sam asked about the API limits. Draft ready.

**For your information**: a shipping update and a calendar change

**Low priority**: 7 newsletters and notifications`),
      };
    case "pr-reviewer":
      return {
        name: i18n._(msg`PR reviewer`),
        summary: i18n._(msg`Reviews pull requests waiting on you`),
        sample: i18n._(msg`**2 pull requests are waiting on you**

**#482 Add retry to webhook delivery**
- Retries on 404 too, so a deleted endpoint is retried five times. Retry only 5xx and timeouts?
- No test for the backoff cap.

Suggested review: request changes.

**#479 Fix date parsing in reports**
Looks good. Suggested review: approve.`),
      };
    case "topic-watch":
      return {
        name: i18n._(msg`Topic watch`),
        summary: i18n._(msg`A weekly digest of what changed on topics you follow`),
        sample: i18n._(msg`**This week**

**Open-source AI agents**
- A major release adds scheduled tasks (3 days ago)
- Two new comparisons; both call memory the main gap

**competitor.example**
- Pricing: the Team plan went from $20 to $25 per seat

Nothing new on battery recycling.`),
      };
    case "social-media":
      return {
        name: i18n._(msg`Social media`),
        summary: i18n._(msg`Plans and writes posts for the company's channels`),
        sample: i18n._(msg`**LinkedIn**
We cut onboarding from two weeks to two days. Here is what we stopped doing.

**Instagram**
Two days, not two weeks. Swipe for the three steps we dropped.

Image brief sent to the designer. Ready to publish when you say so.`),
      };
    case "designer":
      return {
        name: i18n._(msg`Designer`),
        summary: i18n._(msg`Makes posters, ad visuals and social images`),
        sample: i18n._(msg`**Poster for the spring sale, 1080×1350**

- Headline: Spring sale, 30% off everything
- Your logo bottom right, brand green background

File attached. Want a square version for the feed?`),
      };
    case "ads-manager":
      return {
        name: i18n._(msg`Ads manager`),
        summary: i18n._(msg`Plans and runs paid campaigns`),
        sample: i18n._(msg`**Campaign: spring sale leads**

- Audience: women 25 to 44 within 20 km of the shop
- Budget: €15 a day for 14 days
- Three ad texts and two visuals, ready for review

Nothing goes live until you confirm.`),
      };
    case "email-marketer":
      return {
        name: i18n._(msg`Email marketing`),
        summary: i18n._(msg`Writes newsletters and email campaigns`),
        sample: i18n._(msg`**Subject:** Your spring checklist is here
**Preview:** Five minutes, five fixes before the busy season

Hi Anna, spring is our busiest month, so we put together...

Goes to: newsletter subscribers. Ready to schedule.`),
      };
    case "web-builder":
      return {
        name: i18n._(msg`Web builder`),
        summary: i18n._(msg`Builds landing pages and keeps the site up to date`),
        sample: i18n._(msg`**Landing page: free consultation**

1. Hero: Book a free 20-minute consultation
2. Three benefits with icons
3. Two customer quotes
4. Form: name, email, preferred day

Page text and layout ready to publish.`),
      };
    case "copywriter":
      return {
        name: i18n._(msg`Copywriter`),
        summary: i18n._(msg`Writes articles, site copy and guides`),
        sample: i18n._(msg`**How to choose a family dentist: 5 questions to ask**

Choosing a dentist is easy until you need one on a Saturday. Before you book, ask...

1,100 words, with a title and meta description for search. Ready to publish.`),
      };
    case "customer-care":
      return {
        name: i18n._(msg`Customer care`),
        summary: i18n._(msg`Answers customers and follows requests to the end`),
        sample: i18n._(msg`**Reply to Marco, order #4821**

Hi Marco, sorry the parcel is late. It left our warehouse on Monday and the courier
now expects to deliver it on Thursday. Here is the tracking link...

Ready to send.`),
      };
    case "analyst":
      return {
        name: i18n._(msg`Analyst`),
        summary: i18n._(msg`Turns numbers into reports and dashboards`),
        sample: i18n._(msg`**Last week**

- Site visits: 3,240, up 12%
- Leads: 41, up 5
- Cost per lead: €8.40, down from €9.10

Most new leads came from the spring post. Worth boosting it?`),
      };
    case "sales":
      return {
        name: i18n._(msg`Sales`),
        summary: i18n._(msg`Follows leads, offers and deals`),
        sample: i18n._(msg`**Open deals**

- Rossi Srl, €4,800: send the revised offer by Friday
- Bianchi & Co, €2,100: call back after their board meeting

Draft reply to the new lead from the website is ready.`),
      };
    default:
      return template;
  }
}
