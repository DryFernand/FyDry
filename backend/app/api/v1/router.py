from fastapi import APIRouter
from app.api.v1.endpoints import health, auth, onboarding, financial, notifications, planning, categories, push, cron, search, imports

api_router = APIRouter()
api_router.include_router(health.router, tags=["Health"])
api_router.include_router(auth.router, prefix="/auth", tags=["Authentication & Security"])
api_router.include_router(onboarding.router, prefix="/onboarding", tags=["User Onboarding & Profile"])
api_router.include_router(financial.router, tags=["Financial Core (Accounts, Expenses, Incomes, Budgets, Debts)"])
api_router.include_router(notifications.router, tags=["Email Sync & Intelligent Notifications"])
api_router.include_router(planning.router, tags=["Planning (Recurring, Goals, Insights)"])
api_router.include_router(categories.router, tags=["Categories"])
api_router.include_router(push.router, tags=["Push Notifications"])
api_router.include_router(cron.router, tags=["Cron"])
api_router.include_router(search.router, tags=["Search"])
api_router.include_router(imports.router, tags=["Imports"])
