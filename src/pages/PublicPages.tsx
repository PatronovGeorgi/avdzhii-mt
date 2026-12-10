function PageShell({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-cream-100">
      <header className="flex items-center gap-2 border-b border-stone-200/60 bg-cream-50 px-5 py-3">
        <img
          src="/icon-512.webp"
          alt=""
          className="h-7 w-7 rounded-lg object-cover"
        />
        <span className="font-display text-lg font-semibold text-forest-900">
          Авджии МТ
        </span>
      </header>
      <main className="mx-auto max-w-2xl px-5 py-8">
        <h1 className="font-display text-2xl font-semibold text-forest-900">
          {title}
        </h1>
        <div className="mt-6 flex flex-col gap-4 text-[15px] leading-relaxed text-stone-700">
          {children}
        </div>
        <a
          href="/"
          className="mt-10 inline-block rounded-2xl bg-forest-700 px-6 py-3 text-sm font-semibold text-white shadow transition active:scale-[0.98]"
        >
          Към приложението
        </a>
      </main>
    </div>
  );
}

function Section({ heading, children }: { heading: string; children: React.ReactNode }) {
  return (
    <section className="rounded-3xl bg-white p-5 shadow-sm border border-stone-100">
      <h2 className="font-display text-lg font-semibold text-forest-900">
        {heading}
      </h2>
      <div className="mt-2 flex flex-col gap-2">{children}</div>
    </section>
  );
}

export function PrivacyPage() {
  return (
    <PageShell title="Политика за поверителност">
      <p>
        Тази политика описва какви данни събира приложението „Авджии МТ“ и как
        се използват. Целта е единствено организацията на ловарското
        дружество и неговите групи.
      </p>

      <Section heading="Какви данни съхраняваме">
        <ul className="list-disc pl-5 flex flex-col gap-1.5">
          <li>Име и фамилия или прякор — както го въведете в профила си.</li>
          <li>Ел. поща — използва се за вход (код по имейл или Google).</li>
          <li>Групата, в която сте член, и вашата роля в нея.</li>
          <li>
            Отговорите ви за посещаемост („Идвам“ / „Не идвам“) на събитията.
          </li>
          <li>
            Данни за известията — идентификатор на устройството ви, за да
            получавате push съобщения, ако сте ги включили.
          </li>
        </ul>
      </Section>

      <Section heading="За какво се използват">
        <p>
          Данните се използват само за организиране на дейността на
          дружеството: календар на събитията, разпределение на мериите по
          групи, отчитане на посещаемостта и известия за предстоящи излети.
        </p>
      </Section>

      <Section heading="Споделяне с трети страни">
        <p>
          Данните ви не се продават, не се рекламират и не се споделят с трети
          страни за техни цели. Приложението използва Supabase (хостинг на
          данни) и Google (вход с Google акаунт) само доколкото е необходимо за
          работата на приложението.
        </p>
      </Section>

      <Section heading="Изтриване на данни">
        <p>
          Ако искате да изтриете акаунта и данните си, пишете на{' '}
          <a
            href="mailto:gtpatronov@gmail.com"
            className="font-semibold text-forest-700 underline"
          >
            gtpatronov@gmail.com
          </a>{' '}
          и ще бъдат премахнати.
        </p>
      </Section>
    </PageShell>
  );
}

export function TermsPage() {
  return (
    <PageShell title="Условия за ползване">
      <p>
        Приложението „Авджии МТ“ е за членовете на ловарното дружество и неговите
        групи. С влизането си приемате тези кратки условия.
      </p>

      <Section heading="Кой може да ползва приложението">
        <p>
          Членове на дружеството, поканени от администратор на група с код за
          присъединяване. Профилът е личен — не споделяйте акаунта си и не
          отговаряйте на събития от името на други.
        </p>
      </Section>

      <Section heading="Какво се очаква от вас">
        <ul className="list-disc pl-5 flex flex-col gap-1.5">
          <li>Въвеждайте верни данни (име, отговори за посещаемост).</li>
          <li>
            Не публикувайте съдържание, което не е свързано с дейността на
            дружеството.
          </li>
          <li>
            Администраторите на групите отговарят за събитията и
            разпределението на своата група.
          </li>
        </ul>
      </Section>

      <Section heading="Събитията и разпределението">
        <p>
          Информацията в приложението (събития, мерии, разпределение по седмици)
          е организационна. Ловът се проведи по действащото законодателство,
          наредбите на дружеството и указанията на ръководителите на лова.
        </p>
      </Section>

      <Section heading="Промени и прекратяване">
        <p>
          Условията могат да се допълват при промени в работата на
          приложението. Администраторът може да спре достъпа на потребител,
          който нарушава тези правила. За въпроси:{' '}
          <a
            href="mailto:gtpatronov@gmail.com"
            className="font-semibold text-forest-700 underline"
          >
            gtpatronov@gmail.com
          </a>
          .
        </p>
      </Section>
    </PageShell>
  );
}
