/**
 * SENTRY - Controle de Sessão e Autenticação do Front-end
 */

async function initAuth(requiredRole = null) {
    try {
        const response = await apiFetch('/auth/me');
        const user = response?.data?.user;

        if (!user) {
            window.location.href = '/login.html';
            return null;
        }

        // Verifica se o usuário tem a role exigida para esta tela
        if (requiredRole && user.role_name !== requiredRole) {
            if (user.role_name === 'ADMIN') {
                window.location.href = '/dashboard-admin.html';
            } else {
                window.location.href = '/dashboard-user.html';
            }
            return null;
        }

        // Injeta dados do usuário na interface
        populateUserInterface(user);
        setupLogout();
        setupMobileMenu();

        return user;
    } catch (err) {
        console.warn('Sessão não autenticada:', err.message);
        window.location.href = '/login.html';
        return null;
    }
}

function populateUserInterface(user) {
    const nameEls = document.querySelectorAll('.user-name-display');
    const roleEls = document.querySelectorAll('.user-role-display');
    const avatarEls = document.querySelectorAll('.avatar-initials');

    nameEls.forEach(el => el.textContent = user.name);
    roleEls.forEach(el => el.textContent = user.role_name === 'ADMIN' ? 'Administrador' : (user.job_title || 'Usuário'));

    const initials = user.name
        .split(' ')
        .map(n => n[0])
        .slice(0, 2)
        .join('')
        .toUpperCase();

    avatarEls.forEach(el => el.textContent = initials);
}

function setupLogout() {
    const logoutBtns = document.querySelectorAll('.btn-logout');
    logoutBtns.forEach(btn => {
        btn.addEventListener('click', async (e) => {
            e.preventDefault();
            try {
                await apiFetch('/auth/logout', { method: 'POST' });
                showToast('Sessão encerrada.', 'info');
                setTimeout(() => {
                    window.location.href = '/login.html';
                }, 400);
            } catch (err) {
                window.location.href = '/login.html';
            }
        });
    });
}

function setupMobileMenu() {
    const menuBtn = document.querySelector('.mobile-menu-btn');
    const sidebar = document.querySelector('.app-sidebar');

    if (menuBtn && sidebar) {
        menuBtn.addEventListener('click', () => {
            sidebar.classList.toggle('open');
        });

        // Fechar sidebar ao clicar fora em telas pequenas
        document.addEventListener('click', (e) => {
            if (sidebar.classList.contains('open') && !sidebar.contains(e.target) && !menuBtn.contains(e.target)) {
                sidebar.classList.remove('open');
            }
        });
    }
}
