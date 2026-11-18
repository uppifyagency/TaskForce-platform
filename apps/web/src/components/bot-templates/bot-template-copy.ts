import { useLingui } from "@lingui/react/macro";
import type { BotTemplate } from "@rakazo/contracts";

export type BotTemplateCopy = Pick<BotTemplate, "name" | "summary" | "sample">;

/**
 * Each template's name, summary and sample in the app's language. The English here must match
 * `BOT_TEMPLATES` (a test checks); a template without copy here shows the server's English.
 */
export function useBotTemplateCopy(): (template: BotTemplate) => BotTemplateCopy {
  const { t } = useLingui();
  return (template) => {
    switch (template.id) {
      case "morning-briefing":
        return {
          name: t`Morning briefing`,
          summary: t`Your day at a glance, every weekday morning`,
          sample: t`**Thursday**

**Calendar**
- 10:00 Design review, moved to 11:30
- 14:00 Call with Dana

**Needs you**
- Alex asked for the Q4 numbers by noon
- A contract is waiting for your signature

**Worth knowing**
- Light rain after 4pm
- Two stories on the topics you follow`,
        };
      case "inbox-triage":
        return {
          name: t`Inbox triage`,
          summary: t`Sorts new email and drafts the replies`,
          sample: t`**12 new since 8:00**

**Reply needed**
1. Priya wants to move Friday's review. Draft: "Friday works if we start at 2."
2. Your card expires on the 30th. Draft ready.
3. Sam asked about the API limits. Draft ready.

**For your information**: a shipping update and a calendar change

**Low priority**: 7 newsletters and notifications`,
        };
      case "pr-reviewer":
        return {
          name: t`PR reviewer`,
          summary: t`Reviews pull requests waiting on you`,
          sample: t`**2 pull requests are waiting on you**

**#482 Add retry to webhook delivery**
- Retries on 404 too, so a deleted endpoint is retried five times. Retry only 5xx and timeouts?
- No test for the backoff cap.

Suggested review: request changes.

**#479 Fix date parsing in reports**
Looks good. Suggested review: approve.`,
        };
      case "topic-watch":
        return {
          name: t`Topic watch`,
          summary: t`A weekly digest of what changed on topics you follow`,
          sample: t`**This week**

**Open-source AI agents**
- A major release adds scheduled tasks (3 days ago)
- Two new comparisons; both call memory the main gap

**competitor.example**
- Pricing: the Team plan went from $20 to $25 per seat

Nothing new on battery recycling.`,
        };
      case "social-media":
        return {
          name: t`Social media`,
          summary: t`Plans and writes posts for the company's channels`,
          sample: t`**LinkedIn**
We cut onboarding from two weeks to two days. Here is what we stopped doing.

**Instagram**
Two days, not two weeks. Swipe for the three steps we dropped.

Image brief sent to the designer. Ready to publish when you say so.`,
        };
      case "designer":
        return {
          name: t`Designer`,
          summary: t`Makes posters, ad visuals and social images`,
          sample: t`**Poster for the spring sale, 1080×1350**

- Headline: Spring sale, 30% off everything
- Your logo bottom right, brand green background

File attached. Want a square version for the feed?`,
        };
      case "ads-manager":
        return {
          name: t`Ads manager`,
          summary: t`Plans and runs paid campaigns`,
          sample: t`**Campaign: spring sale leads**

- Audience: women 25 to 44 within 20 km of the shop
- Budget: €15 a day for 14 days
- Three ad texts and two visuals, ready for review

Nothing goes live until you confirm.`,
        };
      case "email-marketer":
        return {
          name: t`Email marketing`,
          summary: t`Writes newsletters and email campaigns`,
          sample: t`**Subject:** Your spring checklist is here
**Preview:** Five minutes, five fixes before the busy season

Hi Anna, spring is our busiest month, so we put together...

Goes to: newsletter subscribers. Ready to schedule.`,
        };
      case "web-builder":
        return {
          name: t`Web builder`,
          summary: t`Builds landing pages and keeps the site up to date`,
          sample: t`**Landing page: free consultation**

1. Hero: Book a free 20-minute consultation
2. Three benefits with icons
3. Two customer quotes
4. Form: name, email, preferred day

Page text and layout ready to publish.`,
        };
      case "copywriter":
        return {
          name: t`Copywriter`,
          summary: t`Writes articles, site copy and guides`,
          sample: t`**How to choose a family dentist: 5 questions to ask**

Choosing a dentist is easy until you need one on a Saturday. Before you book, ask...

1,100 words, with a title and meta description for search. Ready to publish.`,
        };
      case "customer-care":
        return {
          name: t`Customer care`,
          summary: t`Answers customers and follows requests to the end`,
          sample: t`**Reply to Marco, order #4821**

Hi Marco, sorry the parcel is late. It left our warehouse on Monday and the courier
now expects to deliver it on Thursday. Here is the tracking link...

Ready to send.`,
        };
      case "analyst":
        return {
          name: t`Analyst`,
          summary: t`Turns numbers into reports and dashboards`,
          sample: t`**Last week**

- Site visits: 3,240, up 12%
- Leads: 41, up 5
- Cost per lead: €8.40, down from €9.10

Most new leads came from the spring post. Worth boosting it?`,
        };
      case "sales":
        return {
          name: t`Sales`,
          summary: t`Follows leads, offers and deals`,
          sample: t`**Open deals**

- Rossi Srl, €4,800: send the revised offer by Friday
- Bianchi & Co, €2,100: call back after their board meeting

Draft reply to the new lead from the website is ready.`,
        };
      default:
        return template;
    }
  };
}
