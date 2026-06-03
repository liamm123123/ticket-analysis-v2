package com.geekplus.ticket.config;

import com.zaxxer.hikari.HikariDataSource;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Primary;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

import javax.sql.DataSource;

@Configuration
public class AppConfig {

    @Value("${pg.host:localhost}")              private String pgHost;
    @Value("${pg.port:5432}")                   private int    pgPort;
    @Value("${pg.database:ticket_analysis}")    private String pgDatabase;
    @Value("${pg.username:ticket_user}")        private String pgUsername;
    @Value("${pg.password:ticket2026}")         private String pgPassword;

    @Bean
    @Primary
    public DataSource pgDataSource() {
        HikariDataSource ds = new HikariDataSource();
        ds.setDriverClassName("org.postgresql.Driver");
        ds.setJdbcUrl(String.format(
            "jdbc:postgresql://%s:%d/%s?useUnicode=true&characterEncoding=UTF-8",
            pgHost, pgPort, pgDatabase));
        ds.setUsername(pgUsername);
        ds.setPassword(pgPassword);
        ds.setMaximumPoolSize(10);
        return ds;
    }

    @Bean
    @Primary
    public JdbcTemplate jdbcTemplate(DataSource pgDataSource) {
        return new JdbcTemplate(pgDataSource);
    }

    @Bean
    public DataSource mysqlDataSource(
            @Value("${mysql.host}") String host,
            @Value("${mysql.port}") int port,
            @Value("${mysql.database}") String database,
            @Value("${mysql.username}") String username,
            @Value("${mysql.password}") String password) {
        DriverManagerDataSource ds = new DriverManagerDataSource();
        ds.setDriverClassName("com.mysql.cj.jdbc.Driver");
        ds.setUrl(String.format(
                "jdbc:mysql://%s:%d/%s?useUnicode=true&characterEncoding=UTF-8&serverTimezone=Asia/Shanghai&connectTimeout=10000",
                host, port, database));
        ds.setUsername(username);
        ds.setPassword(password);
        return ds;
    }

    @Bean
    public JdbcTemplate mysqlJdbcTemplate(@Qualifier("mysqlDataSource") DataSource mysqlDataSource) {
        return new JdbcTemplate(mysqlDataSource);
    }
}

