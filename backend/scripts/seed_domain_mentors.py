#!/usr/bin/env python3
"""Seed five approved demo mentors for every student-facing domain.

The script is idempotent: existing seed accounts are updated in place instead of
being duplicated. It creates the auth user, approved user profile, mentor
profile, expertise rows, credentials and (when the embedding provider is
available) the semantic-search vector.

Run from the backend directory:

    python scripts/seed_domain_mentors.py
"""
from __future__ import annotations

import sys
from datetime import datetime, timezone
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND))

import extensions  # noqa: E402
from common.ai.client import openrouter_embedding  # noqa: E402
from common.ai.embeddings import profile_text, valid_embedding  # noqa: E402

PASSWORD = 'MentorDemo@2026'
SEED_TAG = 'domain-mentor-v2'
LEGACY_SEED_TAG = 'domain-mentor-v1'


def mentor(
    email: str,
    name: str,
    field: str,
    industry: str,
    title: str,
    role: str,
    mode: str,
    focus: str,
    skills: list[str],
    topics: list[str],
    paths: list[str],
    education: str,
    certification: str,
    cert_issuer: str,
    years: int,
) -> dict:
    bio = (
        f'{title} with {years}+ years in {industry}. Focused on {focus}. '
        f'I mentor students on {topics[0].lower()}, {topics[1].lower()} and {topics[2].lower()}.'
    )
    background = (
        f'Experience across {industry.lower()} and {field.lower()} projects. '
        f'Comfortable with {", ".join(skills[:4])}.'
    )
    return {
        'email': email,
        'name': name,
        'field': field,
        'industry': industry,
        'title': title,
        'role': role,
        'mode': mode,
        'focus': focus,
        'skills': skills,
        'topics': topics,
        'paths': paths,
        'education': education,
        'certification': certification,
        'cert_issuer': cert_issuer,
        'years': years,
        'bio': bio,
        'background': background,
    }


PROFILES = [
    # Software Engineer
    mentor('mentor.software01@iitm.ac.in', 'Aarav Mehta', 'Software Engineer', 'Software Product', 'Senior Software Engineer', 'Backend Engineer', 'Online',
           'distributed systems, API design and production software delivery',
           ['Python', 'Go', 'PostgreSQL', 'REST APIs', 'Microservices', 'System design'],
           ['Backend interviews', 'System design', 'Software engineering careers'],
           ['Backend Engineer', 'Senior Software Engineer', 'Staff Engineer'],
           'B.Tech in Computer Science', 'AWS Certified Developer - Associate', 'Amazon Web Services', 11),
    mentor('mentor.software02@iitm.ac.in', 'Isha Raman', 'Software Engineer', 'SaaS', 'Engineering Manager, Software', 'Software Engineering Manager', 'Hybrid',
           'engineering leadership, code quality and scalable team delivery',
           ['Java', 'Spring Boot', 'Microservices', 'SQL', 'Code review', 'Agile'],
           ['Software engineering careers', 'Engineering management', 'Code quality'],
           ['Software Engineer', 'Tech Lead', 'Engineering Manager'],
           'B.E. in Information Technology', 'AWS Certified Solutions Architect - Associate', 'Amazon Web Services', 12),
    mentor('mentor.software03@iitm.ac.in', 'Neha Kulkarni', 'Software Engineer', 'Consumer Tech', 'Frontend Software Engineer', 'Frontend Engineer', 'Hybrid',
           'React applications, frontend architecture and accessible interfaces',
           ['JavaScript', 'TypeScript', 'React', 'Testing', 'Accessibility', 'Performance'],
           ['Frontend interviews', 'Frontend architecture', 'Portfolio reviews'],
           ['Frontend Engineer', 'Senior Frontend Engineer', 'Software Engineer'],
           'B.Tech in Computer Science', 'Meta Front-End Developer Professional Certificate', 'Meta', 9),
    mentor('mentor.software04@iitm.ac.in', 'Karthik Subramanian', 'Software Engineer', 'Cloud Infrastructure', 'Systems Software Engineer', 'Systems Engineer', 'In person',
           'low-level systems, performance tuning and reliable distributed software',
           ['C++', 'Go', 'Linux', 'Distributed systems', 'Performance tuning', 'Debugging'],
           ['Systems programming', 'Software interview prep', 'Performance engineering'],
           ['Systems Engineer', 'Platform Engineer', 'Software Engineer'],
           'B.Tech in Electronics', 'Google Cloud Professional DevOps Engineer', 'Google Cloud', 10),
    mentor('mentor.software05@iitm.ac.in', 'Rohan Iyer', 'Software Engineer', 'Cybersecurity', 'Security Software Engineer', 'Application Security Engineer', 'Online',
           'secure coding, application security and threat-aware software design',
           ['Secure coding', 'Threat modeling', 'OWASP', 'Cloud security', 'Python', 'Incident response'],
           ['Application security', 'Security interviews', 'Secure design'],
           ['Security Engineer', 'AppSec Engineer', 'Software Engineer'],
           'B.Tech in Cybersecurity', 'CISSP', 'ISC2', 13),
    mentor('mentor.software06@iitm.ac.in', 'Meghna Pillai', 'Software Engineer', 'Developer Tools', 'Staff Software Engineer', 'Platform Engineer', 'Hybrid',
           'developer platforms, API infrastructure and reliable engineering systems',
           ['Go', 'Kubernetes', 'gRPC', 'PostgreSQL', 'Observability', 'System design'],
           ['Platform engineering', 'System design', 'Software engineering careers'],
           ['Platform Engineer', 'Staff Software Engineer', 'Engineering Lead'],
           'B.Tech in Computer Science', 'Certified Kubernetes Administrator', 'Cloud Native Computing Foundation', 12),

    # ML Engineer
    mentor('mentor.ml01@iitm.ac.in', 'Ananya Rao', 'ML Engineer', 'Artificial Intelligence', 'Senior ML Engineer', 'ML Engineer', 'Online',
           'recommendation systems, deep learning and production model deployment',
           ['Python', 'PyTorch', 'Deep learning', 'Recommendation systems', 'Model deployment'],
           ['ML careers', 'ML projects', 'Model deployment'],
           ['ML Engineer', 'Senior ML Engineer', 'Data Scientist'],
           'M.Tech in Artificial Intelligence', 'TensorFlow Developer Certificate', 'Google', 10),
    mentor('mentor.ml02@iitm.ac.in', 'Sneha Pillai', 'ML Engineer', 'MLOps', 'MLOps Engineer', 'MLOps Engineer', 'Online',
           'production ML, model monitoring and ML platform engineering',
           ['MLOps', 'MLflow', 'Docker', 'Kubernetes', 'Model monitoring', 'CI/CD'],
           ['MLOps careers', 'Model monitoring', 'Production ML'],
           ['MLOps Engineer', 'ML Platform Engineer', 'ML Engineer'],
           'B.Tech in Computer Science', 'AWS Certified Machine Learning - Specialty', 'Amazon Web Services', 9),
    mentor('mentor.ml03@iitm.ac.in', 'Arjun Desai', 'ML Engineer', 'Computer Vision', 'Computer Vision ML Engineer', 'Computer Vision Engineer', 'Hybrid',
           'object detection, image segmentation and applied vision systems',
           ['Computer vision', 'OpenCV', 'PyTorch', 'Object detection', 'Image segmentation'],
           ['Computer vision projects', 'Vision interviews', 'Applied ML'],
           ['Computer Vision Engineer', 'ML Engineer', 'Perception Engineer'],
           'M.Tech in Robotics', 'NVIDIA Deep Learning Institute Computer Vision', 'NVIDIA', 8),
    mentor('mentor.ml04@iitm.ac.in', 'Meera Krishnan', 'ML Engineer', 'NLP', 'NLP ML Engineer', 'NLP Engineer', 'Online',
           'transformers, text understanding and information retrieval',
           ['NLP', 'Transformers', 'Hugging Face', 'Text classification', 'Information retrieval'],
           ['NLP projects', 'Transformer models', 'ML interviews'],
           ['NLP Engineer', 'ML Engineer', 'Research Engineer'],
           'M.Sc. in Computational Linguistics', 'Natural Language Processing Specialization', 'DeepLearning.AI', 9),
    mentor('mentor.ml05@iitm.ac.in', 'Rakesh Menon', 'ML Engineer', 'E-commerce', 'Recommendation Systems ML Engineer', 'ML Engineer', 'Hybrid',
           'ranking, personalization and feature engineering for recommendations',
           ['Python', 'Ranking', 'Feature engineering', 'Spark', 'A/B testing', 'SQL'],
           ['Recommendation systems', 'Ranking', 'ML interviews'],
           ['ML Engineer', 'Recommendation Engineer', 'Data Scientist'],
           'M.Tech in Data Science', 'Google Cloud Professional Machine Learning Engineer', 'Google Cloud', 10),
    mentor('mentor.ml06@iitm.ac.in', 'Siddharth Rao', 'ML Engineer', 'FinTech', 'Applied ML Engineer, Forecasting', 'ML Engineer', 'Online',
           'time-series forecasting, feature engineering and production ML models',
           ['Python', 'Time series', 'XGBoost', 'Feature engineering', 'SQL', 'Model deployment'],
           ['Forecasting', 'Applied ML', 'ML interviews'],
           ['ML Engineer', 'Data Scientist', 'Forecasting Analyst'],
           'M.Sc. in Statistics', 'AWS Certified Machine Learning - Specialty', 'Amazon Web Services', 9),

    # AI Engineer
    mentor('mentor.ai01@iitm.ac.in', 'Vikram Shah', 'AI Engineer', 'Artificial Intelligence', 'Applied AI Engineer', 'AI Engineer', 'Hybrid',
           'LLM applications, retrieval augmented generation and evaluation',
           ['LLMs', 'RAG', 'Prompt engineering', 'Python', 'Evaluation', 'Vector databases'],
           ['LLM applications', 'AI engineering', 'RAG systems'],
           ['AI Engineer', 'Applied AI Engineer', 'AI Scientist'],
           'M.Sc. in Computer Science', 'Deep Learning Specialization', 'DeepLearning.AI', 11),
    mentor('mentor.ai02@iitm.ac.in', 'Naina Kapoor', 'AI Engineer', 'Generative AI', 'Generative AI Engineer', 'Generative AI Engineer', 'Online',
           'multimodal generative AI, agent workflows and AI product engineering',
           ['Generative AI', 'Agents', 'LangChain', 'Python', 'APIs', 'Evaluation'],
           ['Generative AI', 'Agent workflows', 'AI product engineering'],
           ['AI Engineer', 'Generative AI Engineer', 'Product Engineer'],
           'B.Tech in Computer Science', 'Generative AI with LLMs', 'DeepLearning.AI', 8),
    mentor('mentor.ai03@iitm.ac.in', 'Sameer Joshi', 'AI Engineer', 'AI Infrastructure', 'AI Platform Engineer', 'AI Platform Engineer', 'Online',
           'model serving, AI infrastructure and reliable GPU workloads',
           ['Model serving', 'Kubernetes', 'GPU', 'Python', 'Observability', 'MLOps'],
           ['AI platform engineering', 'Model serving', 'AI infrastructure'],
           ['AI Platform Engineer', 'MLOps Engineer', 'Infrastructure Engineer'],
           'B.Tech in Information Technology', 'Certified Kubernetes Administrator', 'Cloud Native Computing Foundation', 10),
    mentor('mentor.ai04@iitm.ac.in', 'Rhea Malhotra', 'AI Engineer', 'Enterprise AI', 'AI Solutions Engineer', 'AI Solutions Engineer', 'Hybrid',
           'enterprise AI solution design, stakeholder delivery and cloud integration',
           ['Solution design', 'LLMs', 'Python', 'APIs', 'Cloud', 'Communication'],
           ['AI solutions', 'AI consulting', 'Enterprise AI'],
           ['Solutions Engineer', 'AI Engineer', 'AI Consultant'],
           'B.Tech with MBA', 'AWS Certified AI Practitioner', 'Amazon Web Services', 9),
    mentor('mentor.ai05@iitm.ac.in', 'Aditya Nair', 'AI Engineer', 'AI Safety', 'AI Safety & Evaluation Engineer', 'AI Evaluation Engineer', 'Online',
           'evaluation, guardrails and responsible deployment of AI systems',
           ['Evaluation', 'Guardrails', 'Red teaming', 'Python', 'Responsible AI', 'Data quality'],
           ['AI safety', 'Evaluation', 'Responsible AI'],
           ['AI Evaluation Engineer', 'AI Safety Engineer', 'AI Engineer'],
           'M.Sc. in Artificial Intelligence', 'AI Ethics and Governance', 'Linux Foundation', 8),
    mentor('mentor.ai06@iitm.ac.in', 'Kavya Iyer', 'AI Engineer', 'Customer Experience', 'Conversational AI Engineer', 'AI Engineer', 'Hybrid',
           'voice and chat assistants, dialogue systems and LLM evaluation',
           ['Conversational AI', 'LLMs', 'Speech-to-text', 'RAG', 'Python', 'Evaluation'],
           ['Conversational AI', 'Voice assistants', 'AI engineering'],
           ['AI Engineer', 'Conversational AI Engineer', 'AI Product Engineer'],
           'B.Tech in Computer Science', 'Google Cloud Professional Machine Learning Engineer', 'Google Cloud', 8),

    # Tester
    mentor('mentor.tester01@iitm.ac.in', 'Priyanka Deshmukh', 'Tester', 'Software Quality', 'QA Automation Engineer', 'QA Automation Engineer', 'Online',
           'test automation frameworks, API testing and CI quality gates',
           ['Selenium', 'Playwright', 'Python', 'Pytest', 'API testing', 'CI/CD'],
           ['QA automation', 'Testing careers', 'Automation frameworks'],
           ['QA Engineer', 'SDET', 'Automation Engineer'],
           'B.Tech in Computer Science', 'ISTQB Certified Tester', 'ISTQB', 9),
    mentor('mentor.tester02@iitm.ac.in', 'Vivek Ranganathan', 'Tester', 'Software Quality', 'SDET', 'SDET', 'Hybrid',
           'developer-facing testing, test architecture and reliable automation suites',
           ['Java', 'TestNG', 'REST Assured', 'Playwright', 'Docker', 'CI/CD'],
           ['SDET careers', 'Test architecture', 'API testing'],
           ['SDET', 'QA Engineer', 'Automation Engineer'],
           'B.E. in Computer Science', 'ISTQB Advanced Test Automation Engineer', 'ISTQB', 10),
    mentor('mentor.tester03@iitm.ac.in', 'Shalini Bose', 'Tester', 'Performance Engineering', 'Performance Test Engineer', 'Performance Test Engineer', 'Online',
           'load testing, performance diagnostics and release readiness',
           ['JMeter', 'Gatling', 'Performance testing', 'Monitoring', 'SQL', 'Python'],
           ['Performance testing', 'Load testing', 'QA careers'],
           ['Performance Tester', 'QA Engineer', 'Performance Engineer'],
           'B.Tech in Information Technology', 'ISTQB Performance Testing', 'ISTQB', 8),
    mentor('mentor.tester04@iitm.ac.in', 'Farhan Ali', 'Tester', 'Software Quality', 'Manual QA Lead', 'QA Lead', 'In person',
           'test planning, manual QA and release quality management',
           ['Test planning', 'Manual testing', 'Regression testing', 'Bug reporting', 'Agile', 'Release management'],
           ['Manual testing', 'QA leadership', 'Release quality'],
           ['QA Lead', 'Test Manager', 'QA Engineer'],
           'B.Sc. in Computer Science', 'ISTQB Foundation Level', 'ISTQB', 11),
    mentor('mentor.tester05@iitm.ac.in', 'Nisha Verma', 'Tester', 'Security Testing', 'Security QA Engineer', 'Security Tester', 'Hybrid',
           'security testing, vulnerability validation and secure release checks',
           ['Security testing', 'OWASP', 'Burp Suite', 'API security', 'Python', 'Test automation'],
           ['Security testing', 'AppSec QA', 'QA careers'],
           ['Security Tester', 'QA Engineer', 'AppSec Analyst'],
           'B.Tech in Cybersecurity', 'Certified Ethical Hacker (CEH)', 'EC-Council', 9),
    mentor('mentor.tester06@iitm.ac.in', 'Arvind Kumar', 'Tester', 'Mobile Apps', 'Mobile QA Automation Engineer', 'Mobile QA Engineer', 'Online',
           'mobile test automation, device coverage and release quality',
           ['Appium', 'Java', 'API testing', 'CI/CD', 'BrowserStack', 'Test planning'],
           ['Mobile testing', 'QA automation', 'Testing careers'],
           ['Mobile QA Engineer', 'SDET', 'Automation Engineer'],
           'B.Tech in Information Technology', 'ISTQB Mobile Testing', 'ISTQB', 9),

    # Full Stack
    mentor('mentor.fullstack01@iitm.ac.in', 'Devansh Rao', 'Full Stack', 'SaaS', 'Full Stack Engineer', 'Full Stack Engineer', 'Hybrid',
           'React and Node.js product delivery, APIs and cloud deployment',
           ['JavaScript', 'TypeScript', 'React', 'Node.js', 'PostgreSQL', 'AWS'],
           ['Full-stack projects', 'Full-stack interviews', 'Product engineering'],
           ['Full Stack Engineer', 'Senior Full Stack Engineer', 'Product Engineer'],
           'B.Tech in Computer Science', 'Meta Full-Stack Developer Certificate', 'Meta', 9),
    mentor('mentor.fullstack02@iitm.ac.in', 'Sanya Mehta', 'Full Stack', 'E-commerce', 'Full Stack Developer', 'Full Stack Developer', 'Online',
           'end-to-end web applications, REST APIs and testing',
           ['React', 'Next.js', 'Node.js', 'REST APIs', 'MongoDB', 'Testing'],
           ['Full-stack development', 'API design', 'Portfolio projects'],
           ['Full Stack Developer', 'Web Developer', 'Software Engineer'],
           'B.Tech in Information Technology', 'MongoDB Associate Developer', 'MongoDB', 8),
    mentor('mentor.fullstack03@iitm.ac.in', 'Aman Agrawal', 'Full Stack', 'Startups', 'Full Stack Product Engineer', 'Product Engineer', 'Online',
           'rapid prototyping, product engineering and startup delivery',
           ['React', 'Python', 'FastAPI', 'PostgreSQL', 'Product thinking', 'AWS'],
           ['Startup engineering', 'Product engineering', 'Full-stack projects'],
           ['Product Engineer', 'Full Stack Engineer', 'Founding Engineer'],
           'B.Tech with MBA', 'AWS Certified Developer - Associate', 'Amazon Web Services', 9),
    mentor('mentor.fullstack04@iitm.ac.in', 'Manish Reddy', 'Full Stack', 'Enterprise Software', 'Full Stack Java Engineer', 'Java Full Stack Developer', 'Hybrid',
           'Java and Spring enterprise applications, SQL and microservices',
           ['Java', 'Spring Boot', 'Angular', 'SQL', 'Microservices', 'Docker'],
           ['Java full-stack', 'Enterprise applications', 'Interview prep'],
           ['Java Full Stack Developer', 'Software Engineer', 'Backend Engineer'],
           'B.Tech in Computer Science', 'Oracle Certified Professional Java SE', 'Oracle', 11),
    mentor('mentor.fullstack05@iitm.ac.in', 'Aisha Khan', 'Full Stack', 'Cloud Services', 'Full Stack Cloud Engineer', 'Cloud Full Stack Engineer', 'In person',
           'cloud-native full-stack applications, serverless APIs and CI/CD',
           ['TypeScript', 'React', 'Node.js', 'AWS Lambda', 'DynamoDB', 'CI/CD'],
           ['Cloud full-stack', 'Serverless', 'Full-stack careers'],
           ['Full Stack Engineer', 'Cloud Engineer', 'Serverless Engineer'],
           'B.Tech in Computer Science', 'AWS Certified Solutions Architect - Associate', 'Amazon Web Services', 10),
    mentor('mentor.fullstack06@iitm.ac.in', 'Nandini Rao', 'Full Stack', 'FinTech', 'Full Stack TypeScript Engineer', 'Full Stack Engineer', 'Hybrid',
           'TypeScript product development, GraphQL APIs and cloud deployment',
           ['TypeScript', 'React', 'Node.js', 'GraphQL', 'PostgreSQL', 'AWS'],
           ['Full-stack TypeScript', 'GraphQL', 'Product engineering'],
           ['Full Stack Engineer', 'Product Engineer', 'Senior Full Stack Engineer'],
           'B.Tech in Computer Science', 'AWS Certified Developer - Associate', 'Amazon Web Services', 8),
]


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def find_profile_by_email(email: str) -> dict | None:
    rows = (
        extensions.sb.table('user_profiles')
        .select('id,email,name,role')
        .eq('email', email)
        .limit(1)
        .execute()
        .data
        or []
    )
    return rows[0] if rows else None


def find_auth_user_by_email(email: str):
    try:
        users = extensions.sb.auth.admin.list_users()
    except Exception:
        return None
    for user in users:
        if (getattr(user, 'email', '') or '').lower() == email.lower():
            return user
    return None


def ensure_auth_user(seed: dict) -> tuple[str, bool]:
    existing = find_profile_by_email(seed['email'])
    if existing:
        if existing.get('role') != 'mentor':
            raise RuntimeError(f"{seed['email']} is already used by a {existing.get('role')} profile")
        return existing['id'], False

    auth_user = find_auth_user_by_email(seed['email'])
    if auth_user is None:
        created = extensions.sb.auth.admin.create_user({
            'email': seed['email'],
            'password': PASSWORD,
            'email_confirm': True,
            'user_metadata': {'name': seed['name'], 'seed': SEED_TAG},
        })
        auth_user = created.user
        created_new = True
    else:
        created_new = False

    timestamp = now_iso()
    extensions.sb.table('user_profiles').upsert({
        'id': auth_user.id,
        'email': seed['email'],
        'name': seed['name'],
        'role': 'mentor',
        'approved': True,
        'active': True,
        'updated_at': timestamp,
    }).execute()
    return auth_user.id, created_new


def ensure_admin_id() -> str | None:
    rows = (
        extensions.sb.table('user_profiles')
        .select('id')
        .eq('role', 'admin')
        .eq('active', True)
        .eq('approved', True)
        .limit(1)
        .execute()
        .data
        or []
    )
    return rows[0]['id'] if rows else None


def ensure_mentor_profile(seed: dict, user_id: str, admin_id: str | None) -> str:
    timestamp = now_iso()
    ai_profile = {
        'skills': seed['skills'],
        'industries': [seed['industry']],
        'roles': [seed['title']],
        'experience': f"{seed['years']}+ years in {seed['industry']}",
        'education': seed['education'],
        'career_paths': seed['paths'],
        'mentoring_topics': seed['topics'],
        'summary': seed['bio'],
    }
    payload = {
        'user_id': user_id,
        'title': seed['title'],
        'role': seed['role'],
        'field': seed['field'],
        'industry': seed['industry'],
        'bio': seed['bio'],
        'background': seed['background'],
        'linkedin': f"https://www.linkedin.com/in/demo-{seed['email'].split('@')[0]}",
        'mode': seed['mode'],
        'slots': 5,
        'hours': '4-6 hours',
        'available': True,
        'ai_profile': ai_profile,
        'profile_indexed_at': timestamp,
        'approval_status': 'approved',
        'rejection_comment': None,
        'reviewed_by': admin_id,
        'reviewed_at': timestamp,
        'updated_at': timestamp,
    }

    existing = (
        extensions.sb.table('mentor_profiles')
        .select('id')
        .eq('user_id', user_id)
        .limit(1)
        .execute()
        .data
        or []
    )
    if existing:
        profile_id = existing[0]['id']
        extensions.sb.table('mentor_profiles').update(payload).eq('id', profile_id).execute()
    else:
        created = extensions.sb.table('mentor_profiles').insert(payload).execute().data or []
        if not created:
            raise RuntimeError(f"Could not create mentor profile for {seed['email']}")
        profile_id = created[0]['id']

    extensions.sb.table('mentor_expertise').delete().eq('mentor_id', profile_id).execute()
    expertise_rows = []
    for index, skill in enumerate(seed['skills']):
        expertise_rows.append({
            'mentor_id': profile_id,
            'skill': skill,
            'level': 'Expert' if index == 0 else ('Advanced' if index < 3 else 'Intermediate'),
            'years': max(2, seed['years'] - index - 1),
        })
    if expertise_rows:
        extensions.sb.table('mentor_expertise').insert(expertise_rows).execute()

    extensions.sb.table('mentor_credentials').delete().eq('mentor_id', profile_id).execute()
    extensions.sb.table('mentor_credentials').insert([
        {
            'mentor_id': profile_id,
            'credential_type': 'degree',
            'title': seed['education'],
            'issuer': 'University',
            'year': str(2026 - seed['years'] - 4),
            'verified': True,
            'verified_by': admin_id,
        },
        {
            'mentor_id': profile_id,
            'credential_type': 'certification',
            'title': seed['certification'],
            'issuer': seed['cert_issuer'],
            'year': '2023',
            'verified': True,
            'verified_by': admin_id,
        },
    ]).execute()

    return profile_id


def ensure_vector(seed: dict, profile_id: str, mentor_record: dict, enabled: bool) -> bool:
    if not enabled:
        return False
    text = (
        f"{profile_text(mentor_record)} | Topics: {', '.join(seed['topics'])} | "
        f"Skills: {', '.join(seed['skills'])} | Paths: {', '.join(seed['paths'])} | "
        f"Industries: {seed['industry']}"
    )
    vector = openrouter_embedding(text)
    if not valid_embedding(vector):
        return False
    timestamp = now_iso()
    existing = (
        extensions.sb.table('mentor_vectors')
        .select('id')
        .eq('mentor_id', profile_id)
        .limit(1)
        .execute()
        .data
        or []
    )
    payload = {
        'mentor_id': profile_id,
        'embedding': vector,
        'extracted_metadata': {
            'skills': seed['skills'],
            'industries': [seed['industry']],
            'roles': [seed['title']],
            'experience': f"{seed['years']}+ years in {seed['industry']}",
            'education': seed['education'],
            'career_paths': seed['paths'],
            'mentoring_topics': seed['topics'],
            'summary': seed['bio'],
        },
        'updated_at': timestamp,
    }
    if existing:
        extensions.sb.table('mentor_vectors').update(payload).eq('id', existing[0]['id']).execute()
    else:
        extensions.sb.table('mentor_vectors').insert(payload).execute()
    return True


def remove_legacy_seed_users() -> int:
    """Delete accounts created by the previous six-domain seed run."""
    removed = 0
    try:
        users = extensions.sb.auth.admin.list_users(per_page=1000)
    except Exception:
        users = extensions.sb.auth.admin.list_users()
    for user in users:
        metadata = getattr(user, 'user_metadata', None) or {}
        if metadata.get('seed') != LEGACY_SEED_TAG:
            continue
        email = getattr(user, 'email', '')
        try:
            extensions.sb.auth.admin.delete_user(user.id)
            removed += 1
            print(f'REMOVED legacy {email}')
        except Exception as exc:
            print(f'ERR removing legacy {email}: {exc}')
    return removed


def main() -> int:
    extensions.init_extensions(extensions.app)
    with extensions.app.app_context():
        legacy_removed = remove_legacy_seed_users()
        print(f'Legacy seed accounts removed: {legacy_removed}')
        admin_id = ensure_admin_id()
        probe = openrouter_embedding('domain mentor semantic indexing probe')
        embeddings_enabled = valid_embedding(probe)
        print(f'Embedding provider: {"available" if embeddings_enabled else "unavailable (profiles will still use keyword fallback)"}')

        created_count = 0
        updated_count = 0
        vector_count = 0
        failures = []
        for seed in PROFILES:
            try:
                user_id, created = ensure_auth_user(seed)
                profile_id = ensure_mentor_profile(seed, user_id, admin_id)
                mentor_record = {
                    'name': seed['name'],
                    'title': seed['title'],
                    'role': seed['role'],
                    'field': seed['field'],
                    'industry': seed['industry'],
                    'bio': seed['bio'],
                    'background': seed['background'],
                    'experience': f"{seed['years']}+ years",
                    'education': seed['education'],
                    'career_paths': seed['paths'],
                    'skills': seed['skills'],
                    'mentoring_topics': seed['topics'],
                }
                if ensure_vector(seed, profile_id, mentor_record, embeddings_enabled):
                    vector_count += 1
                if created:
                    created_count += 1
                else:
                    updated_count += 1
                print(f"OK  {seed['field']:<16} {seed['email']:<34} {seed['name']}")
            except Exception as exc:
                failures.append((seed['email'], str(exc)))
                print(f"ERR {seed['field']:<16} {seed['email']:<34} {exc}")

        print('\nSummary')
        print(f'  created: {created_count}')
        print(f'  updated: {updated_count}')
        print(f'  vectors: {vector_count}')
        print(f'  failed:  {len(failures)}')
        if failures:
            for email, error in failures:
                print(f'  - {email}: {error}')
            return 1
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
