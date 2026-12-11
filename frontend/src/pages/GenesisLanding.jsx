import { useState } from "react";
import "./GenesisLanding.css";

const navLinks = ["Home", "Agents", "Use Cases", "Pricing", "Docs"];

const features = [
  {
    icon: "⚡",
    tone: "amber",
    title: "Autonomous Agents",
    description: "Agents that plan, execute & think step-by-step.",
    visual: "bars",
  },
  {
    icon: "🧠",
    tone: "violet",
    title: "Memory & Learning",
    description: "Agents retain memory and improve over time.",
    visual: "orbit",
  },
  {
    icon: "▶",
    tone: "green",
    title: "Real-time Execution",
    description: "Fast responses with async task processing.",
    visual: "pulse",
  },
];

const steps = [
  {
    num: "01",
    title: "Start with a prompt",
    description:
      "Start with a simple prompt describing what you want your agent to do. Our builder interprets your idea and creates the structure for you in seconds.",
    cta: "Learn More",
    visual: "prompt",
  },
  {
    num: "02",
    title: "Adjust and personalize",
    description:
      "Adjust tasks, actions and integrations. Add personality, rules and data sources to make the agent work exactly the way you want.",
    cta: "Learn More",
    visual: "config",
  },
  {
    num: "03",
    title: "Launch & Automate",
    description:
      "Deploy your agent and let it run. It executes tasks autonomously, reports results, and continues working in the background.",
    cta: "Learn More",
    visual: "launch",
  },
];

const testimonials = [
  {
    name: "Richard Nelson",
    role: "Founder & CEO",
    avatar: "RN",
    tone: "a1",
    quote:
      "We built and deployed a research agent in an afternoon. What used to take our team days now runs automatically with clear, reliable reports.",
  },
  {
    name: "Sophia Martinez",
    role: "Founder & CEO",
    avatar: "SM",
    tone: "a2",
    quote:
      "Genesis made it simple to turn a rough prompt into a real workflow. The agent plans, executes, and keeps us in the loop without constant supervision.",
  },
  {
    name: "Ethan Roberts",
    role: "Founder & CEO",
    avatar: "ER",
    tone: "a3",
    quote:
      "The real-time execution is impressive. Our support agent handles routine tasks fast and hands off the edge cases with the right context.",
  },
  {
    name: "Isabella Kim",
    role: "Founder & CEO",
    avatar: "IK",
    tone: "a4",
    quote:
      "Memory and learning changed everything for us. The agent gets better every week and feels like a true teammate instead of a static bot.",
  },
  {
    name: "Liam Johnson",
    role: "Founder & CEO",
    avatar: "LJ",
    tone: "a5",
    quote:
      "Setup was effortless. We described the outcome we wanted, tweaked a few rules, and launched an agent that actually delivers.",
  },
  {
    name: "Ava Patel",
    role: "Founder & CEO",
    avatar: "AP",
    tone: "a6",
    quote:
      "From prompt to production in minutes. Genesis gives us the speed of no-code with the control we need for serious automation.",
  },
];

const faqs = [
  {
    q: "Do I need coding or design experience to use PrebuiltUI?",
    a: "No. You can start with a plain-language prompt, pick a template, and launch an agent without writing code. Developers can still extend workflows with APIs and custom logic when needed.",
  },
  {
    q: "What is PrebuiltUI and how does it help developers and designers?",
    a: "PrebuiltUI provides ready-made, customizable UI building blocks and agent workflows so teams can ship faster. Designers get polished components, and developers get clean, production-friendly structures.",
  },
  {
    q: "Can I use PrebuiltUI components in my existing project?",
    a: "Yes. Components are designed to drop into existing React projects. You can adapt the styles, structure, and behavior to match your product.",
  },
  {
    q: "How customizable are the generated components?",
    a: "Highly customizable. You can change layout, content, styling, behavior, and integrations. Start with a generated baseline and tailor it to your exact use case.",
  },
  {
    q: "Does PrebuiltUI support team collaboration?",
    a: "Yes. Teams can share agents, workflows, and templates, manage access, and collaborate on iterations so everyone stays aligned from idea to deployment.",
  },
  {
    q: "Can I try PrebuiltUI before purchasing a plan?",
    a: "Absolutely. You can explore the platform for free, build your first agent, and upgrade only when you need more capacity or advanced features.",
  },
];

const plans = [
  {
    name: "Starter",
    price: "$19",
    period: "/month",
    description: "For individuals and small teams",
    cta: "Get Started",
    featured: false,
    features: [
      "Up to 10 projects",
      "10 AI tasks/month",
      "Basic text generation",
      "Simple chatbot access",
      "Email support only",
      "Community resources",
    ],
  },
  {
    name: "Professional",
    price: "$49",
    period: "/month",
    description: "For growing teams and startups",
    cta: "Upgrade Now",
    featured: true,
    features: [
      "Unlimited AI tasks",
      "API integration",
      "Text & image outputs",
      "Priority chat & email support",
      "Detailed analytics",
      "Team collaboration",
    ],
  },
  {
    name: "Enterprise",
    price: "$149",
    period: "/month",
    description: "For enterprises and agencies",
    cta: "Contact Sales",
    featured: false,
    features: [
      "Custom AI models",
      "Team access control",
      "Dedicated account manager",
      "Secure private API",
      "SLA uptime guarantee",
      "24/7 premium support",
    ],
  },
];

function BrandMark() {
  return (
    <span className="g-brand" aria-label="Genesis home">
      <span className="g-brand-mark" aria-hidden="true">
        g
      </span>
      <span>Genesis</span>
    </span>
  );
}

function FeatureVisual({ type }) {
  if (type === "bars") {
    return (
      <div className="g-feature-visual" aria-hidden="true">
        <div className="g-visual-bars">
          <span style={{ height: "35%" }} />
          <span style={{ height: "60%" }} />
          <span style={{ height: "45%" }} />
          <span style={{ height: "85%" }} />
          <span style={{ height: "55%" }} />
          <span style={{ height: "70%" }} />
        </div>
      </div>
    );
  }

  if (type === "orbit") {
    return (
      <div className="g-feature-visual" aria-hidden="true">
        <div className="g-visual-orbit">
          <div className="g-visual-orbit-core" />
        </div>
      </div>
    );
  }

  return (
    <div className="g-feature-visual" aria-hidden="true">
      <div className="g-visual-pulse-rows">
        <div className="g-visual-pulse">
          <span className="dot" />
          <span className="line" />
        </div>
        <div className="g-visual-pulse" style={{ opacity: 0.6 }}>
          <span className="dot" style={{ background: "#f59e0b", boxShadow: "0 0 0 6px rgba(245,158,11,0.1)" }} />
          <span className="line" style={{ background: "linear-gradient(90deg, rgba(245,158,11,0.6), rgba(245,158,11,0))" }} />
        </div>
        <div className="g-visual-pulse" style={{ opacity: 0.35 }}>
          <span className="dot" style={{ background: "#a78bfa", boxShadow: "0 0 0 6px rgba(167,139,250,0.1)" }} />
          <span className="line" style={{ background: "linear-gradient(90deg, rgba(167,139,250,0.6), rgba(167,139,250,0))" }} />
        </div>
      </div>
    </div>
  );
}

function StepVisual({ type }) {
  if (type === "prompt") {
    return (
      <div className="g-prompt-mock">
        <p className="g-prompt-mock-label">Agent prompt</p>
        <p className="g-prompt-mock-text">
          Create an agent that <span className="hl">researches competitors</span>, summarizes insights, and
          sends a weekly report.
        </p>
        <div className="g-prompt-mock-bar">
          <div className="g-prompt-mock-chips">
            <span className="g-chip">Research</span>
            <span className="g-chip">Summarize</span>
            <span className="g-chip">Report</span>
          </div>
          <span className="g-send-btn" aria-hidden="true">↑</span>
        </div>
      </div>
    );
  }

  if (type === "config") {
    return (
      <div className="g-config-mock">
        <div className="g-config-row">
          <div className="g-config-row-left">
            <span className="g-config-icon">◎</span>
            <div>
              <p className="g-config-name">Web research</p>
              <p className="g-config-sub">Collect sources and signals</p>
            </div>
          </div>
          <span className="g-toggle on" aria-hidden="true" />
        </div>
        <div className="g-config-row">
          <div className="g-config-row-left">
            <span className="g-config-icon">✦</span>
            <div>
              <p className="g-config-name">Memory</p>
              <p className="g-config-sub">Retain context over time</p>
            </div>
          </div>
          <span className="g-toggle on" aria-hidden="true" />
        </div>
        <div className="g-config-row">
          <div className="g-config-row-left">
            <span className="g-config-icon">⇄</span>
            <div>
              <p className="g-config-name">Slack integration</p>
              <p className="g-config-sub">Send updates to your team</p>
            </div>
          </div>
          <span className="g-toggle" aria-hidden="true" />
        </div>
      </div>
    );
  }

  return (
    <div className="g-launch-mock">
      <div className="g-launch-status">
        <span className="pulse" aria-hidden="true" />
        Agent is live & running
      </div>
      <div className="g-launch-cards">
        <div className="g-launch-item">
          <div>
            <p className="g-launch-item-title">Research competitors</p>
            <p className="g-launch-item-meta">Completed 2 min ago</p>
          </div>
          <span className="g-launch-tag done">Done</span>
        </div>
        <div className="g-launch-item">
          <div>
            <p className="g-launch-item-title">Generate weekly summary</p>
            <p className="g-launch-item-meta">Processing now</p>
          </div>
          <span className="g-launch-tag running">Running</span>
        </div>
        <div className="g-launch-item">
          <div>
            <p className="g-launch-item-title">Send report to Slack</p>
            <p className="g-launch-item-meta">Queued next</p>
          </div>
          <span className="g-launch-tag running">Queued</span>
        </div>
      </div>
    </div>
  );
}

export default function GenesisLanding() {
  const [openFaq, setOpenFaq] = useState(0);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  return (
    <div className="genesis">
      <div className="g-glow g-glow-hero-a" aria-hidden="true" />
      <div className="g-glow g-glow-hero-b" aria-hidden="true" />

      {/* Nav */}
      <header className="g-nav">
        <div className="g-nav-inner">
          <a href="#home" aria-label="Genesis home">
            <BrandMark />
          </a>

          <button
            type="button"
            className="g-mobile-menu-btn"
            aria-label="Toggle menu"
            aria-expanded={mobileNavOpen}
            onClick={() => setMobileNavOpen((v) => !v)}
          >
            <span />
            <span />
            <span />
          </button>

          <nav className={`g-nav-links ${mobileNavOpen ? "open" : ""}`} aria-label="Primary">
            {navLinks.map((link) => (
              <a
                key={link}
                href={`#${link.toLowerCase().replace(/\s+/g, "-")}`}
                onClick={() => setMobileNavOpen(false)}
              >
                {link}
              </a>
            ))}
          </nav>

          <div className="g-nav-actions">
            <a className="g-btn-pill g-btn-pill-primary" href="#pricing">
              Sign Up
            </a>
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="g-hero" id="home">
        <div className="g-container">
          <div className="g-badge">
            <span className="g-badge-dot" aria-hidden="true" />
            <span>Smart, Fast, Always Active.</span>
            <a className="g-badge-action" href="#pricing">
              Launch App <span aria-hidden="true">→</span>
            </a>
          </div>

          <h1>
            Build, Deploy &amp; Talk to AI
            <br />
            Agents in Seconds.
          </h1>

          <p className="g-hero-sub">
            Design AI assistants that research, plan, and execute tasks — all powered by your prompts.
          </p>

          <div className="g-hero-ctas">
            <a className="g-btn g-btn-primary" href="#pricing">
              Create Agent
            </a>
            <a className="g-btn g-btn-secondary" href="#use-cases">
              <span aria-hidden="true">▷</span> Watch Demo
            </a>
          </div>

          <div className="g-trust">
            <p className="g-trust-label">Trusting by leading brands, including —</p>
            <div className="g-trust-logos" aria-label="Trusted brands">
              {["Framer", "Loom", "Medium", "Dribbble"].map((name) => (
                <span className="g-logo-item" key={name}>
                  <span className="g-logo-mark" aria-hidden="true">◈</span>
                  {name}
                </span>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Features */}
      <section className="g-section" id="agents">
        <div className="g-container">
          <div className="g-features-header">
            <div>
              <p className="g-section-label">Agent features</p>
              <h2 className="g-section-heading">Built for autonomous work.</h2>
              <p className="g-section-sub">
                Design AI assistants that research, plan, and execute tasks — all powered by your prompts.
              </p>
            </div>
          </div>

          <div className="g-features-grid">
            {features.map((feature) => (
              <article className="g-feature-card" key={feature.title}>
                <div className={`g-feature-icon ${feature.tone}`} aria-hidden="true">
                  {feature.icon}
                </div>
                <h3>{feature.title}</h3>
                <p>{feature.description}</p>
                <FeatureVisual type={feature.visual} />
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* Workflow */}
      <section className="g-section" id="use-cases">
        <div className="g-glow g-glow-mid" aria-hidden="true" />
        <div className="g-container">
          <p className="g-section-label">How it works</p>
          <h2 className="g-section-heading">From idea to autonomous agent quickly and effortlessly.</h2>
          <p className="g-section-sub">
            Empower your business with AI agents that optimize processes and accelerate performance.
          </p>

          <div className="g-workflow-grid">
            {steps.map((step, index) => (
              <article className={`g-step-card ${index === 1 ? "reverse" : ""}`} key={step.num}>
                <div className="g-step-visual">
                  <StepVisual type={step.visual} />
                </div>
                <div className="g-step-content">
                  <p className="g-step-num">{step.num}</p>
                  <h3>{step.title}</h3>
                  <p>{step.description}</p>
                  <a className="g-link-arrow" href="#pricing">
                    {step.cta} <span aria-hidden="true">→</span>
                  </a>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* Testimonials */}
      <section className="g-section" id="testimonials">
        <div className="g-container">
          <p className="g-section-label">Testimonials</p>
          <h2 className="g-section-heading">Hear what our trusted users say about our AI agents.</h2>
          <p className="g-section-sub">
            Teams use Genesis to build agents that plan, execute, and deliver results — without the busywork.
          </p>

          <div className="g-testimonials-grid">
            {testimonials.map((t) => (
              <article className="g-testimonial-card" key={t.name}>
                <div className="g-testimonial-top">
                  <div className={`g-avatar ${t.tone}`} aria-hidden="true">
                    {t.avatar}
                  </div>
                  <div>
                    <p className="g-testimonial-name">{t.name}</p>
                    <p className="g-testimonial-role">{t.role}</p>
                  </div>
                </div>
                <p className="g-testimonial-quote">“{t.quote}”</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section className="g-section" id="docs">
        <div className="g-container g-faq-layout">
          <div>
            <p className="g-section-label">FAQ</p>
            <h2 className="g-section-heading">Frequently asked questions</h2>
            <p className="g-section-sub">
              Everything you need to know about building, customizing, and deploying AI agents with Genesis.
            </p>
          </div>

          <div className="g-faq-list">
            {faqs.map((faq, index) => {
              const isOpen = openFaq === index;
              return (
                <div className={`g-faq-item ${isOpen ? "open" : ""}`} key={faq.q}>
                  <button
                    type="button"
                    className="g-faq-question"
                    aria-expanded={isOpen}
                    onClick={() => setOpenFaq(isOpen ? -1 : index)}
                  >
                    <span>{faq.q}</span>
                    <span className="g-faq-icon" aria-hidden="true">
                      {isOpen ? "−" : "+"}
                    </span>
                  </button>
                  {isOpen && <p className="g-faq-answer">{faq.a}</p>}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Pricing */}
      <section className="g-section" id="pricing">
        <div className="g-container">
          <p className="g-section-label">Pricing</p>
          <h2 className="g-section-heading center">Simple plans for every team.</h2>
          <p className="g-section-sub center">
            Start free, scale as you grow. No hidden fees and no surprises.
          </p>

          <div className="g-pricing-grid">
            {plans.map((plan) => (
              <article className={`g-price-card ${plan.featured ? "featured" : ""}`} key={plan.name}>
                {plan.featured && <span className="g-price-popular">Popular</span>}
                <p className="g-price-plan">{plan.name}</p>
                <div className="g-price-amount">
                  <span className="g-price-value">{plan.price}</span>
                  <span className="g-price-period">{plan.period}</span>
                </div>
                <p className="g-price-desc">{plan.description}</p>
                <button type="button" className="g-price-btn">
                  {plan.cta}
                </button>
                <ul className="g-price-features">
                  {plan.features.map((feature) => (
                    <li className="g-price-feature" key={feature}>
                      <span className="g-check" aria-hidden="true">✓</span>
                      <span>{feature}</span>
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* CTA + Footer */}
      <section className="g-cta-wrap">
        <div className="g-container">
          <div className="g-cta-banner">
            <div className="g-glow g-glow-cta-top" aria-hidden="true" />
            <div className="g-glow g-glow-cta-bottom" aria-hidden="true" />
            <div className="g-cta-inner">
              <h2>Ready to build?</h2>
              <p>See how fast you can turn your ideas into reality. Get started for free, no credit card required.</p>
              <a className="g-btn g-btn-primary" href="#home">
                Try now <span className="g-btn-arrow" aria-hidden="true">→</span>
              </a>
            </div>
          </div>

          <footer className="g-footer">
            <div className="g-footer-top">
              <div className="g-footer-brand">
                <BrandMark />
                <p>Build AI agents for free.</p>
              </div>

              <nav className="g-footer-links" aria-label="Footer">
                <a href="#home">Terms of Service</a>
                <a href="#home">Privacy Policy</a>
                <a href="#home">Security</a>
                <a href="#home">Sitemap</a>
              </nav>

              <div className="g-footer-socials" aria-label="Social links">
                <a className="g-social-btn" href="https://x.com" target="_blank" rel="noreferrer" aria-label="X">X</a>
                <a className="g-social-btn" href="https://github.com" target="_blank" rel="noreferrer" aria-label="GitHub">GH</a>
                <a className="g-social-btn" href="https://www.linkedin.com" target="_blank" rel="noreferrer" aria-label="LinkedIn">in</a>
              </div>
            </div>

            <div className="g-footer-bottom">
              <p>© {new Date().getFullYear()} PrebuiltUI. All rights reserved.</p>
              <p className="g-footer-note">Build Ai agents for free</p>
            </div>
          </footer>
        </div>
      </section>
    </div>
  );
}