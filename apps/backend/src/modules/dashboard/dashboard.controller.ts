import { Controller, Get, Query } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { DashboardService } from './dashboard.service';
import { Roles } from '../../common/decorators/roles.decorator';
import { Role } from '@malodge/shared';

@ApiTags('Dashboard')
@ApiBearerAuth()
@Controller('dashboard')
export class DashboardController {
  constructor(private dashboardService: DashboardService) {}

  @Get()
  @Roles(Role.MANAGER)
  @ApiOperation({ summary: 'Get dashboard summary metrics — MANAGER+ only' })
  getSummary() {
    return this.dashboardService.getSummary();
  }

  @Get('week')
  @Roles(Role.MANAGER)
  @ApiOperation({ summary: 'Home page: arrivals, departures and stays under way of each day of a week (from Monday)' })
  getWeek(@Query('start') start?: string) {
    return this.dashboardService.week(start);
  }

  @Get('overview')
  @Roles(Role.MANAGER)
  @ApiOperation({ summary: 'Home page: occupancy over three months, extras / arrivals / nights of the week and the month' })
  getOverview() {
    return this.dashboardService.overview();
  }

  @Get('today')
  @Roles(Role.MANAGER)
  @ApiOperation({ summary: 'Home page: today’s arrivals and departures, the week’s arrivals, what is waiting to be done' })
  getToday() {
    return this.dashboardService.today();
  }
}
