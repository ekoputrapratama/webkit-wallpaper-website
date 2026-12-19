import { Link } from "react-router-dom";

const CONTACT_EMAIL = "mixaline27@gmail.com";
const UPDATED = "December 20, 2026";

/** Privacy policy for the website and the WebWallpaper desktop app. */
export default function PrivacyPage() {
  return (
    <article className="legal-page">
      <h1>Privacy Policy</h1>
      <p className="muted">Last updated {UPDATED}</p>

      <p>
        This policy covers this website (the WebWallpaper theme gallery) and the
        WebWallpaper desktop app for Windows and Linux, including the version in the
        Microsoft Store. Both are made by Mixaline. If you have a question about your
        data, email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
      </p>

      <h2>The WebWallpaper desktop app</h2>
      <p>
        The app has no account, and it doesn't collect analytics, usage statistics or
        crash reports. It doesn't send us anything about you or your computer.
      </p>
      <ul>
        <li>
          <strong>Theme store:</strong> when you open the Browse tab or install a theme,
          the app downloads the theme list, pictures and theme files from this site's
          storage, which Google Firebase hosts. Like any web request, this shows Google
          your IP address. The app sends nothing else.
        </li>
        <li>
          <strong>On your computer:</strong> your settings, installed themes and a log
          file stay on your computer, in the app's own folders. While a full-screen app
          is open, the app saves a still picture of your wallpaper in your temporary
          folder. Uninstalling the app removes the files in its own folders.
        </li>
        <li>
          <strong>Themes:</strong> a theme is a web page shown with Microsoft WebView2 on
          Windows or WebKitGTK on Linux. Themes made by other people, or a web address
          you choose to show, may load content from other websites. Those websites have
          their own privacy policies.
        </li>
      </ul>

      <h2>This website</h2>
      <p>You can browse and download themes without an account.</p>
      <ul>
        <li>
          <strong>Your account:</strong> if you register, we keep your email address,
          your display name, and your bio and profile picture if you add them. Sign-in is
          handled by Firebase Authentication, so your password goes to Google and never
          to us.
        </li>
        <li>
          <strong>What other people can see:</strong> your profile, the themes you
          submit, your comments and your likes are public. Your profile record, including
          the email address in it, can be read by anyone who asks the site's database for
          it, so only register with an email address you're comfortable sharing.
        </li>
        <li>
          <strong>Analytics:</strong> the site uses Google Analytics to count page views
          and see which pages are used. Google Analytics uses cookies and receives your
          IP address and browser details.
        </li>
        <li>
          <strong>On your browser:</strong> the site saves whether you've closed the
          Theme Studio notice, and Firebase keeps you signed in, in your browser's local
          storage.
        </li>
      </ul>

      <h2>Who processes your data</h2>
      <p>
        We use Google Firebase (database, file storage and sign-in), Google Analytics,
        and Vercel and Firebase Hosting to serve the site. They process data for us under
        their own terms. We don't sell your data or share it with anyone else, and we
        don't use it for advertising.
      </p>

      <h2>Your choices</h2>
      <ul>
        <li>You can change your display name, bio, picture and email on your profile page.</li>
        <li>You can delete your themes on the Manage page.</li>
        <li>
          To delete a comment, your account or everything linked to it, or to get a copy
          of your data, email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a> from the
          address you registered with. We reply within 30 days.
        </li>
      </ul>

      <h2>Children</h2>
      <p>
        The website isn't meant for children under 13, and we don't knowingly keep
        accounts for them. If you think a child has registered, email us and we'll
        delete the account.
      </p>

      <h2>Changes</h2>
      <p>
        If this policy changes, we'll update it on this page and change the date at the
        top.
      </p>

      <p>
        <Link to="/">Back to themes</Link>
      </p>
    </article>
  );
}
