import { createFileRoute } from "@tanstack/react-router";

// Public privacy notice (Google requires one for the portal's Google Calendar sign-in).
export const Route = createFileRoute("/privacy")({
  head: () => ({
    meta: [
      { title: "Privacy — Bold Portal" },
      { name: "description", content: "How the Bold Portal handles personal information and Google Calendar data." },
    ],
  }),
  component: PrivacyPage,
});

function PrivacyPage() {
  return (
    <main className="min-h-screen bg-background px-6 py-12 text-foreground">
      <article className="mx-auto max-w-2xl space-y-5 text-[15px] leading-7">
        <h1 className="text-3xl font-semibold">Privacy</h1>
        <p className="text-sm text-muted-foreground">Bold Portal (theboldportal.com) · Last updated 7 December 2026</p>
        <p>
          The Bold Portal is the internal system Bold uses to manage enquiries, bookings and communication with the
          businesses and people we work with. This notice explains what we collect and how we use it.
        </p>
        <h2 className="text-xl font-semibold">What we collect</h2>
        <p>
          Contact details you give us (name, business name, phone number, email), notes and messages about our dealings
          with you, and appointment details. Pages you open from our texts may record that they were opened.
        </p>
        <h2 id="walkthroughs" className="text-xl font-semibold">Walkthrough links</h2>
        <p>When you open a personal video link we send by WhatsApp or text, BOLD records when the page opens,
          when playback starts and which parts of the video play. Our team sees this activity on the enquiry
          associated with the link to help with follow-up. If someone forwards the link, their viewing also
          counts towards that enquiry.</p>
        <h2 className="text-xl font-semibold">Google Calendar</h2>
        <p>
          Our staff can connect their own Google Calendar to the portal. When they do, the portal reads their calendar
          events to find meetings with businesses we work with, and creates, moves or cancels Google Calendar events
          (with Google Meet links) that staff book in the portal. We use this data only to schedule those meetings and
          send meeting reminders. We do not sell it, use it for advertising, or share it with anyone else. Google user
          data is handled in line with the Google API Services User Data Policy, including its Limited Use
          requirements. Staff can disconnect at any time from the portal or at myaccount.google.com/permissions, and
          we then delete the stored access.
        </p>
        <h2 className="text-xl font-semibold">How we use and protect information</h2>
        <p>
          We use information to contact you, arrange and remind you about meetings and appointments, and run our
          services. It is stored with our hosting and database providers, protected by access controls, and kept only
          as long as needed for these purposes. We never sell personal information.
        </p>
        <h2 className="text-xl font-semibold">Your choices</h2>
        <p>
          You can ask to see, correct or delete your information, or stop texts at any time by replying STOP or
          emailing us.
        </p>
        <h2 className="text-xl font-semibold">Contact</h2>
        <p>
          peter@gobold.com.au
        </p>
      </article>
    </main>
  );
}
